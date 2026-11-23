import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, ShootStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import { bufferedInterval } from '../availability/availability.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CancellationService } from '../bookings/cancellation.service.js';
import type {
  CreateShootDto,
  CreateTimeBlockDto,
  ReassignPhotographerDto,
  ReplaceWeeklyHoursDto,
  ShootPhotoUploadDto,
  ShootQueryDto,
} from './shoots.dto.js';

const bookingListInclude = {
  photographer: { select: { id: true, displayName: true, userId: true } },
  package: { select: { id: true, name: true } },
} as const;
const bookingInclude = {
  ...bookingListInclude,
  photos: {
    where: { status: 'READY' as const },
    orderBy: { createdAt: 'asc' as const },
  },
  history: { orderBy: { createdAt: 'asc' as const } },
  rescheduleRequests: { orderBy: { createdAt: 'desc' as const } },
} as const;
const activeStatuses: ShootStatus[] = [
  'ASSIGNED',
  'CONFIRMED',
  'IN_PROGRESS',
  'SHOT',
  'EDITING',
  'DELIVERED',
];
const occupiedStatuses: ShootStatus[] = [
  ...activeStatuses,
  'PHOTO_SELECTION',
  'DEPOSIT_PAID',
  'RESCHEDULE_REQUESTED',
];
const reassignableStatuses: ShootStatus[] = [
  'ASSIGNED',
  'DEPOSIT_PAID',
  'CONFIRMED',
];

function range(startAt: string, endAt: string, maxHours = 12) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end <= start ||
    end.getTime() - start.getTime() > maxHours * 3600000
  )
    throw new BadRequestException(
      `Khoảng thời gian phải dài tối đa ${maxHours} giờ và thời điểm kết thúc phải sau bắt đầu.`,
    );
  return { start, end };
}

function localTime(date: Date) {
  const local = new Date(date.getTime() + 7 * 3600000);
  return {
    day: local.toISOString().slice(0, 10),
    weekday: local.getUTCDay(),
    minute: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}

function fitsWeekly(
  start: Date,
  end: Date,
  slots: { weekday: number; startMinute: number; endMinute: number }[],
) {
  const a = localTime(start);
  const b = localTime(end);
  return (
    a.day === b.day &&
    slots.some(
      (slot) =>
        slot.weekday === a.weekday &&
        slot.startMinute <= a.minute &&
        b.minute <= slot.endMinute,
    )
  );
}

@Injectable()
export class ShootsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PortfolioStorageService,
    private readonly cancellations: CancellationService,
  ) {}

  private async profile(userId: string) {
    const profile = await this.prisma.photographerProfile.findUnique({
      where: { userId },
    });
    if (!profile)
      throw new NotFoundException('Không tìm thấy hồ sơ nhiếp ảnh gia.');
    return profile;
  }

  async dashboard(user: AuthUser) {
    const profile = await this.profile(user.id);
    const [upcoming, active, delivered, next] = await Promise.all([
      this.prisma.shootBooking.count({
        where: {
          photographerId: profile.id,
          startAt: { gte: new Date() },
          status: { in: activeStatuses },
        },
      }),
      this.prisma.shootBooking.count({
        where: {
          photographerId: profile.id,
          status: { in: ['IN_PROGRESS', 'SHOT', 'EDITING'] },
        },
      }),
      this.prisma.shootBooking.count({
        where: {
          photographerId: profile.id,
          status: { in: ['DELIVERED', 'COMPLETED'] },
        },
      }),
      this.prisma.shootBooking.findFirst({
        where: {
          photographerId: profile.id,
          startAt: { gte: new Date() },
          status: { in: activeStatuses },
        },
        include: bookingListInclude,
        orderBy: { startAt: 'asc' },
      }),
    ]);
    return { profile, upcoming, active, delivered, next };
  }

  async schedule(user: AuthUser) {
    const profile = await this.profile(user.id);
    const [slots, blocks] = await Promise.all([
      this.prisma.photographerWeeklyHours.findMany({
        where: { photographerId: profile.id },
        orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
      }),
      this.prisma.photographerTimeBlock.findMany({
        where: { photographerId: profile.id, endAt: { gte: new Date() } },
        orderBy: { startAt: 'asc' },
      }),
    ]);
    return { slots, blocks };
  }

  async replaceWeekly(user: AuthUser, dto: ReplaceWeeklyHoursDto) {
    const profile = await this.profile(user.id);
    const slots = [...dto.slots].sort(
      (a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute,
    );
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (
        s.endMinute <= s.startMinute ||
        (i > 0 &&
          slots[i - 1].weekday === s.weekday &&
          slots[i - 1].endMinute > s.startMinute)
      )
        throw new BadRequestException(
          'Các ca trong cùng ngày phải hợp lệ và không trùng nhau.',
        );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${profile.id}))`;
      const future = await tx.shootBooking.findMany({
        where: {
          photographerId: profile.id,
          startAt: { gte: new Date() },
          status: { in: occupiedStatuses },
        },
      });
      if (future.some((item) => !fitsWeekly(item.startAt, item.endAt, slots)))
        throw new BadRequestException(
          'Lịch mới xung đột với buổi chụp đã phân công.',
        );
      const pending = await tx.shootBooking.findMany({
        where: {
          photographerId: profile.id,
          status: 'PENDING_DEPOSIT',
          holdExpiresAt: { gt: new Date() },
          startAt: { gte: new Date() },
        },
      });
      if (pending.some((item) => !fitsWeekly(item.startAt, item.endAt, slots)))
        throw new BadRequestException(
          'Lịch mới xung đột với lượt giữ chỗ đang hiệu lực.',
        );
      await tx.photographerWeeklyHours.deleteMany({
        where: { photographerId: profile.id },
      });
      if (slots.length)
        await tx.photographerWeeklyHours.createMany({
          data: slots.map((s) => ({ ...s, photographerId: profile.id })),
        });
    });
    return this.schedule(user);
  }

  async addBlock(user: AuthUser, dto: CreateTimeBlockDto) {
    const profile = await this.profile(user.id);
    const { start, end } = range(dto.startAt, dto.endAt, 24 * 30);
    if (start < new Date())
      throw new BadRequestException(
        'Chỉ có thể thêm thời gian bận trong tương lai.',
      );
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${profile.id}))`;
      const booking = await tx.shootBooking.findFirst({
        where: {
          photographerId: profile.id,
          status: { in: occupiedStatuses },
          startAt: { lt: end },
          endAt: { gt: start },
        },
      });
      const block = await tx.photographerTimeBlock.findFirst({
        where: {
          photographerId: profile.id,
          startAt: { lt: end },
          endAt: { gt: start },
        },
      });
      const hold = await tx.resourceHold.findFirst({
        where: {
          resourceKey: `PHOTOGRAPHER:${profile.id}`,
          releasedAt: null,
          expiresAt: { gt: new Date() },
          startAt: { lt: end },
          endAt: { gt: start },
        },
      });
      if (booking || block || hold)
        throw new BadRequestException('Khoảng bận trùng lịch đã có.');
      await tx.photographerTimeBlock.create({
        data: {
          photographerId: profile.id,
          startAt: start,
          endAt: end,
          reason: dto.reason?.trim(),
        },
      });
    });
    return this.schedule(user);
  }

  async removeBlock(user: AuthUser, id: string) {
    const profile = await this.profile(user.id);
    const result = await this.prisma.photographerTimeBlock.deleteMany({
      where: { id, photographerId: profile.id },
    });
    if (!result.count)
      throw new NotFoundException('Không tìm thấy khoảng bận.');
    return { ok: true };
  }

  async list(user: AuthUser, query: ShootQueryDto) {
    const profileId =
      user.role === 'PHOTOGRAPHER'
        ? (await this.profile(user.id)).id
        : undefined;
    const where: Prisma.ShootBookingWhereInput = {
      ...(profileId
        ? {
            photographerId: profileId,
            OR: [
              { customerId: null },
              {
                status: {
                  in: [
                    'CONFIRMED',
                    'IN_PROGRESS',
                    'SHOT',
                    'PHOTO_SELECTION',
                    'EDITING',
                    'DELIVERED',
                    'COMPLETED',
                  ],
                },
              },
            ],
          }
        : {}),
      ...(query.status ? { status: query.status as ShootStatus } : {}),
      ...(query.q?.trim()
        ? {
            AND: [
              {
                OR: [
                  {
                    customerName: {
                      contains: query.q.trim(),
                      mode: 'insensitive',
                    },
                  },
                  {
                    location: { contains: query.q.trim(), mode: 'insensitive' },
                  },
                  {
                    photographer: {
                      displayName: {
                        contains: query.q.trim(),
                        mode: 'insensitive',
                      },
                    },
                  },
                ],
              },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.shootBooking.findMany({
        where,
        include: bookingListInclude,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.shootBooking.count({ where }),
    ]);
    return { rows, total };
  }

  async get(user: AuthUser, id: string) {
    const item = await this.prisma.shootBooking.findUnique({
      where: { id },
      include: bookingInclude,
    });
    if (
      !item ||
      (user.role === 'PHOTOGRAPHER' &&
        (item.photographer.userId !== user.id ||
          (item.customerId !== null &&
            ![
              'CONFIRMED',
              'IN_PROGRESS',
              'SHOT',
              'PHOTO_SELECTION',
              'EDITING',
              'DELIVERED',
              'COMPLETED',
            ].includes(item.status))))
    )
      throw new NotFoundException('Không tìm thấy công việc.');
    return item;
  }

  async create(user: AuthUser, dto: CreateShootDto) {
    const { start, end } = range(dto.startAt, dto.endAt);
    if (start < new Date())
      throw new BadRequestException('Thời gian chụp phải ở trong tương lai.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${dto.photographerId}))`;
      const profile = await tx.photographerProfile.findUnique({
        where: { id: dto.photographerId },
        include: { user: true, weeklyHours: true },
      });
      if (!profile || profile.user.status !== 'ACTIVE' || !profile.isAvailable)
        throw new BadRequestException('Nhiếp ảnh gia chưa sẵn sàng nhận lịch.');
      if (!fitsWeekly(start, end, profile.weeklyHours))
        throw new BadRequestException('Giờ chụp nằm ngoài lịch làm việc.');
      const studio = await tx.studioSettings.findUnique({
        where: { id: 'lumora' },
        select: { bookingBufferMinutes: true },
      });
      const bufferMs = (studio?.bookingBufferMinutes ?? 0) * 60_000;
      const proposedHold = bufferedInterval(
        start,
        end,
        studio?.bookingBufferMinutes ?? 0,
      );
      const booking = await tx.shootBooking.findFirst({
        where: {
          photographerId: profile.id,
          status: { in: occupiedStatuses },
          startAt: { lt: new Date(end.getTime() + bufferMs) },
          endAt: { gt: new Date(start.getTime() - bufferMs) },
        },
      });
      const block = await tx.photographerTimeBlock.findFirst({
        where: {
          photographerId: profile.id,
          startAt: { lt: end },
          endAt: { gt: start },
        },
      });
      const hold = await tx.resourceHold.findFirst({
        where: {
          resourceKey: `PHOTOGRAPHER:${profile.id}`,
          releasedAt: null,
          expiresAt: { gt: new Date() },
          startAt: { lt: proposedHold.endAt },
          endAt: { gt: proposedHold.startAt },
        },
      });
      if (booking || block || hold)
        throw new BadRequestException(
          'Nhiếp ảnh gia đã có lịch trong khoảng này.',
        );
      if (
        dto.packageId &&
        !(await tx.servicePackage.findUnique({ where: { id: dto.packageId } }))
      )
        throw new BadRequestException('Gói chụp không tồn tại.');
      return tx.shootBooking.create({
        data: {
          photographerId: profile.id,
          packageId: dto.packageId,
          createdById: user.id,
          customerName: dto.customerName.trim(),
          customerEmail: dto.customerEmail?.trim().toLowerCase(),
          location: dto.location.trim(),
          note: dto.note?.trim(),
          startAt: start,
          endAt: end,
          history: { create: { actorId: user.id, toStatus: 'ASSIGNED' } },
        },
        include: bookingInclude,
      });
    });
  }

  private async availableForBooking(
    tx: Prisma.TransactionClient,
    booking: {
      id: string;
      startAt: Date;
      endAt: Date;
      bookingBufferSnapshotMinutes: number | null;
    },
    photographerId: string,
  ) {
    const profile = await tx.photographerProfile.findUnique({
      where: { id: photographerId },
      include: { user: true, weeklyHours: true },
    });
    if (
      !profile ||
      profile.user.status !== 'ACTIVE' ||
      !profile.isAvailable ||
      !fitsWeekly(booking.startAt, booking.endAt, profile.weeklyHours)
    )
      return null;
    const bufferMinutes =
      booking.bookingBufferSnapshotMinutes ??
      (
        await tx.studioSettings.findUnique({
          where: { id: 'lumora' },
          select: { bookingBufferMinutes: true },
        })
      )?.bookingBufferMinutes ??
      0;
    const proposedHold = bufferedInterval(
      booking.startAt,
      booking.endAt,
      bufferMinutes,
    );
    const block = await tx.photographerTimeBlock.findFirst({
      where: {
        photographerId,
        startAt: { lt: booking.endAt },
        endAt: { gt: booking.startAt },
      },
      select: { id: true },
    });
    if (block) return null;
    const conflict = await tx.shootBooking.findFirst({
      where: {
        id: { not: booking.id },
        photographerId,
        status: { in: occupiedStatuses },
        startAt: {
          lt: new Date(booking.endAt.getTime() + bufferMinutes * 60_000),
        },
        endAt: {
          gt: new Date(booking.startAt.getTime() - bufferMinutes * 60_000),
        },
      },
      select: { id: true },
    });
    if (conflict) return null;
    const hold = await tx.resourceHold.findFirst({
      where: {
        bookingId: { not: booking.id },
        resourceKey: `PHOTOGRAPHER:${photographerId}`,
        releasedAt: null,
        expiresAt: { gt: new Date() },
        startAt: { lt: proposedHold.endAt },
        endAt: { gt: proposedHold.startAt },
      },
      select: { id: true },
    });
    return hold ? null : profile;
  }

  async availablePhotographers(user: AuthUser, id: string) {
    const booking = await this.get(user, id);
    if (
      !reassignableStatuses.includes(booking.status) ||
      booking.startAt <= new Date()
    )
      throw new BadRequestException('Đơn không thể đổi nhiếp ảnh gia lúc này.');
    return this.prisma.$transaction(async (tx) => {
      const profiles = await tx.photographerProfile.findMany({
        where: {
          id: { not: booking.photographerId },
          isAvailable: true,
          user: { status: 'ACTIVE' },
          weeklyHours: {
            some: { weekday: localTime(booking.startAt).weekday },
          },
        },
        select: { id: true },
        orderBy: { displayName: 'asc' },
      });
      const available: { id: string; displayName: string }[] = [];
      for (const profile of profiles) {
        const candidate = await this.availableForBooking(
          tx,
          booking,
          profile.id,
        );
        if (candidate)
          available.push({
            id: candidate.id,
            displayName: candidate.displayName,
          });
      }
      return available;
    });
  }

  async reassignPhotographer(
    user: AuthUser,
    id: string,
    dto: ReassignPhotographerDto,
  ) {
    if (dto.reason.trim().length < 2)
      throw new BadRequestException('Vui lòng nhập lý do đổi nhiếp ảnh gia.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${id}::uuid FOR UPDATE`;
      const booking = await tx.shootBooking.findUnique({ where: { id } });
      if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
      if (
        !reassignableStatuses.includes(booking.status) ||
        booking.startAt <= new Date()
      )
        throw new BadRequestException(
          'Đơn không thể đổi nhiếp ảnh gia lúc này.',
        );
      if (booking.photographerId === dto.photographerId)
        throw new BadRequestException('Nhiếp ảnh gia này đã được phân công.');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${dto.photographerId}))`;
      const candidate = await this.availableForBooking(
        tx,
        booking,
        dto.photographerId,
      );
      if (!candidate)
        throw new ConflictException(
          'Nhiếp ảnh gia không còn khả dụng cho lịch này.',
        );
      const previous = await tx.photographerProfile.findUniqueOrThrow({
        where: { id: booking.photographerId },
        select: { displayName: true },
      });
      await tx.shootBooking.update({
        where: { id },
        data: { photographerId: candidate.id },
      });
      await tx.shootStatusHistory.create({
        data: {
          bookingId: id,
          actorId: user.id,
          fromStatus: booking.status,
          toStatus: booking.status,
          reason: `Đổi nhiếp ảnh gia ${previous.displayName} (${booking.photographerId}) → ${candidate.displayName} (${candidate.id}). ${dto.reason.trim()}`,
        },
      });
      return tx.shootBooking.findUniqueOrThrow({
        where: { id },
        include: bookingInclude,
      });
    });
  }

  async transition(user: AuthUser, id: string, next: ShootStatus) {
    await this.get(user, id);
    if (next === 'CANCELLED' && user.role === 'ADMIN') {
      // Cancelling goes through the policy so received money becomes refunds.
      await this.cancellations.cancel({
        bookingId: id,
        actor: user,
        initiator: 'STUDIO',
        reason: 'Quản trị viên hủy đơn.',
      });
      return this.prisma.shootBooking.findUniqueOrThrow({
        where: { id },
        include: bookingInclude,
      });
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${id}::uuid FOR UPDATE`;
      const item = await tx.shootBooking.findUniqueOrThrow({
        where: { id },
        include: { photos: true },
      });
      const photographerNext: Partial<Record<ShootStatus, ShootStatus[]>> = {
        ASSIGNED: ['IN_PROGRESS'],
        CONFIRMED: ['IN_PROGRESS'],
        IN_PROGRESS: ['SHOT'],
        SHOT: ['PHOTO_SELECTION', 'EDITING'],
        PHOTO_SELECTION: ['EDITING'],
        EDITING: ['DELIVERED'],
      };
      const allowed =
        user.role === 'ADMIN'
          ? (next === 'CONFIRMED' && item.status === 'DEPOSIT_PAID') ||
            (next === 'CANCELLED' &&
              !['CANCELLED', 'COMPLETED', 'EXPIRED'].includes(item.status)) ||
            (next === 'COMPLETED' && item.status === 'DELIVERED')
          : (photographerNext[item.status] ?? []).includes(next);
      if (!allowed)
        throw new BadRequestException('Chuyển trạng thái không hợp lệ.');
      if (next === 'CONFIRMED') {
        const profile = await tx.photographerProfile.findUnique({
          where: { id: item.photographerId },
          include: { user: true, weeklyHours: true },
        });
        const blocked = await tx.photographerTimeBlock.findFirst({
          where: {
            photographerId: item.photographerId,
            startAt: { lt: item.endAt },
            endAt: { gt: item.startAt },
          },
        });
        if (
          !profile ||
          profile.user.status !== 'ACTIVE' ||
          !profile.isAvailable ||
          !fitsWeekly(item.startAt, item.endAt, profile.weeklyHours) ||
          blocked ||
          item.startAt <= new Date()
        )
          throw new BadRequestException(
            'Nhiếp ảnh gia không còn khả dụng để xác nhận đơn.',
          );
      }
      if (
        next === 'DELIVERED' &&
        (!item.photos.some((p) => p.kind === 'FINAL' && p.status === 'READY') ||
          item.photos.some((p) => p.revisionNote && !p.revisionDoneAt))
      )
        throw new BadRequestException(
          'Cần ít nhất một ảnh thành phẩm hợp lệ trước khi bàn giao.',
        );
      const updated = await tx.shootBooking.update({
        where: { id },
        data: { status: next },
        include: bookingInclude,
      });
      if (next === 'CANCELLED') {
        await tx.payment.updateMany({
          where: { bookingId: id, kind: 'DEPOSIT', status: 'PENDING' },
          data: { status: 'EXPIRED' },
        });
        await tx.resourceHold.updateMany({
          where: { bookingId: id, releasedAt: null },
          data: { releasedAt: new Date() },
        });
      }
      if (next === 'CANCELLED' && item.status === 'RESCHEDULE_REQUESTED') {
        await tx.bookingRescheduleRequest.updateMany({
          where: { bookingId: id, status: 'PENDING' },
          data: {
            status: 'CANCELLED',
            decisionReason: 'Quản trị viên hủy đơn.',
            decidedById: user.id,
            decidedAt: new Date(),
          },
        });
      }
      await tx.shootStatusHistory.create({
        data: {
          bookingId: id,
          actorId: user.id,
          fromStatus: item.status,
          toStatus: next,
        },
      });
      return updated;
    });
  }

  async startPhoto(
    user: AuthUser,
    bookingId: string,
    dto: ShootPhotoUploadDto,
  ) {
    const booking = await this.get(user, bookingId);
    if (!['SHOT', 'EDITING'].includes(booking.status))
      throw new BadRequestException(
        'Chỉ tải ảnh trong giai đoạn chụp hoặc hậu kỳ.',
      );
    const objectKey = `shoots/${bookingId}/${randomUUID()}`;
    const photo = await this.prisma.shootPhoto.create({
      data: {
        bookingId,
        uploaderUserId: user.id,
        objectKey,
        originalName: dto.fileName,
        contentType: dto.contentType,
        sizeBytes: dto.sizeBytes,
        kind: dto.kind,
        uploadExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
    try {
      return {
        photoId: photo.id,
        uploadUrl: await this.storage.uploadUrl(objectKey, dto.contentType),
      };
    } catch (error) {
      await this.prisma.shootPhoto.delete({ where: { id: photo.id } });
      throw error;
    }
  }

  async completePhoto(user: AuthUser, bookingId: string, photoId: string) {
    await this.get(user, bookingId);
    const photo = await this.prisma.shootPhoto.findFirst({
      where: { id: photoId, bookingId },
    });
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    if (photo.revisionNote)
      throw new BadRequestException('Không thể xóa ảnh có yêu cầu chỉnh sửa.');
    if (photo.status !== 'PENDING' || photo.uploadExpiresAt < new Date())
      throw new BadRequestException('Lượt tải ảnh đã hết hạn hoặc hoàn tất.');
    await this.storage.verifyImage(
      photo.objectKey,
      photo.contentType,
      photo.sizeBytes,
    );
    await this.prisma.shootPhoto.update({
      where: { id: photoId },
      data: { status: 'READY' },
    });
    return this.get(user, bookingId);
  }

  async photoUrl(user: AuthUser, bookingId: string, photoId: string) {
    await this.get(user, bookingId);
    const photo = await this.prisma.shootPhoto.findFirst({
      where: { id: photoId, bookingId, status: 'READY' },
    });
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    return { url: await this.storage.viewUrl(photo.objectKey) };
  }

  async removePhoto(user: AuthUser, bookingId: string, photoId: string) {
    const booking = await this.get(user, bookingId);
    if (['DELIVERED', 'COMPLETED', 'CANCELLED'].includes(booking.status))
      throw new BadRequestException(
        'Không thể xóa ảnh sau khi bàn giao hoặc đóng công việc.',
      );
    const photo = await this.prisma.shootPhoto.findFirst({
      where: { id: photoId, bookingId },
    });
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    await this.storage.remove(photo.objectKey);
    await this.prisma.shootPhoto.delete({ where: { id: photoId } });
    return { ok: true };
  }

  async requestRevision(
    user: AuthUser,
    bookingId: string,
    photoId: string,
    note: string,
  ) {
    const booking = await this.get(user, bookingId);
    if (!['DELIVERED', 'EDITING'].includes(booking.status))
      throw new BadRequestException('Chưa thể yêu cầu chỉnh sửa ảnh.');
    const photo = await this.prisma.shootPhoto.findFirst({
      where: { id: photoId, bookingId, status: 'READY', kind: 'FINAL' },
    });
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh thành phẩm.');
    await this.prisma.$transaction(async (tx) => {
      await tx.shootPhoto.update({
        where: { id: photoId },
        data: {
          revisionNote: note.trim(),
          revisionRequestedAt: new Date(),
          revisionDoneAt: null,
        },
      });
      if (booking.status === 'DELIVERED') {
        await tx.shootBooking.update({
          where: { id: bookingId },
          data: { status: 'EDITING' },
        });
        await tx.shootStatusHistory.create({
          data: {
            bookingId,
            actorId: user.id,
            fromStatus: 'DELIVERED',
            toStatus: 'EDITING',
          },
        });
      }
    });
    return this.get(user, bookingId);
  }

  async resolveRevision(user: AuthUser, bookingId: string, photoId: string) {
    const booking = await this.get(user, bookingId);
    if (booking.status !== 'EDITING')
      throw new BadRequestException('Công việc không ở giai đoạn chỉnh sửa.');
    const photo = await this.prisma.shootPhoto.findFirst({
      where: { id: photoId, bookingId, status: 'READY' },
    });
    if (!photo?.revisionNote)
      throw new NotFoundException('Không tìm thấy yêu cầu chỉnh sửa.');
    const replacement = await this.prisma.shootPhoto.findFirst({
      where: {
        bookingId,
        id: { not: photoId },
        kind: 'FINAL',
        status: 'READY',
        createdAt: { gt: photo.revisionRequestedAt ?? photo.createdAt },
      },
    });
    if (!replacement)
      throw new BadRequestException(
        'Hãy tải ảnh thành phẩm mới trước khi đánh dấu đã xử lý.',
      );
    await this.prisma.shootPhoto.update({
      where: { id: photoId },
      data: { revisionDoneAt: new Date() },
    });
    return this.get(user, bookingId);
  }
}
