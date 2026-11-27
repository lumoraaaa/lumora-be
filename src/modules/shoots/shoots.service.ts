import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, ShootStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import {
  bufferedInterval,
  parseStudioHours,
} from '../availability/availability.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CancellationService } from '../bookings/cancellation.service.js';
import {
  bookingLinks,
  NotificationsService,
} from '../notifications/notifications.service.js';
import { DEFAULT_CHECKLIST } from '../workspace/checklist-template.js';
import {
  localDayStart,
  photographerStats,
  shootsOnDay,
} from './photographer-stats.js';
import type {
  CreateShootDto,
  CreateTimeBlockDto,
  ReassignPhotographerDto,
  ReplaceWeeklyHoursDto,
  ScheduleQueryDto,
  ShootPhotoUploadDto,
  ShootQueryDto,
} from './shoots.dto.js';

const bookingListInclude = {
  photographer: { select: { id: true, displayName: true, userId: true } },
  package: { select: { id: true, name: true } },
  _count: {
    select: {
      photos: { where: { status: 'READY' as const } },
      checklist: true,
    },
  },
} as const;
const bookingInclude = {
  ...bookingListInclude,
  createdBy: { select: { role: true } },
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
/** Statuses a photographer may see for customer bookings. */
export const photographerVisibleStatuses: ShootStatus[] = [
  'CONFIRMED',
  'IN_PROGRESS',
  'SHOT',
  'PHOTO_SELECTION',
  'EDITING',
  'DELIVERED',
  'COMPLETED',
];
/** Post-production statuses that count against the delivery deadline. */
export const productionStatuses: ShootStatus[] = [
  'SHOT',
  'PHOTO_SELECTION',
  'EDITING',
];
const DAY = 86_400_000;
const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
const statusLabels: Partial<Record<ShootStatus, string>> = {
  CONFIRMED: 'đã xác nhận',
  IN_PROGRESS: 'đang chụp',
  SHOT: 'đã chụp xong',
  PHOTO_SELECTION: 'chờ chọn ảnh',
  EDITING: 'đang hậu kỳ',
  DELIVERED: 'đã bàn giao',
  COMPLETED: 'hoàn tất',
  CANCELLED: 'đã hủy',
};

export function deliveryDueAt(startAt: Date, days: number) {
  return new Date(startAt.getTime() + days * DAY);
}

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
    private readonly notifications: NotificationsService,
  ) {}

  private photographerScope(profileId: string): Prisma.ShootBookingWhereInput {
    return {
      photographerId: profileId,
      OR: [
        { customerId: null },
        { status: { in: photographerVisibleStatuses } },
      ],
    };
  }

  private bookingLabel(item: {
    code: string | null;
    customerName: string;
    startAt: Date;
  }) {
    const date = new Date(item.startAt.getTime() + 7 * 3600000)
      .toISOString()
      .slice(0, 10)
      .split('-')
      .reverse()
      .join('/');
    return `${item.code ? `${item.code} · ` : ''}${item.customerName} (${date})`;
  }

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
    const now = new Date();
    const today = localDayStart(now);
    const tomorrow = new Date(today.getTime() + DAY);
    const weekEnd = new Date(today.getTime() + 7 * DAY);
    const scope = this.photographerScope(profile.id);
    const listSelect = {
      id: true,
      code: true,
      status: true,
      customerName: true,
      location: true,
      startAt: true,
      endAt: true,
      deliveryDueAt: true,
      selectionSubmittedAt: true,
      packageNameSnapshot: true,
      package: { select: { name: true } },
    } as const;
    const [upcoming, open, statusGroups, stats, unreadMessages] =
      await Promise.all([
        this.prisma.shootBooking.findMany({
          where: {
            AND: [scope],
            startAt: { gte: today, lt: weekEnd },
            status: { in: ['ASSIGNED', 'CONFIRMED', 'IN_PROGRESS'] },
          },
          select: listSelect,
          orderBy: { startAt: 'asc' },
          take: 30,
        }),
        this.prisma.shootBooking.findMany({
          where: {
            AND: [scope],
            status: { in: ['IN_PROGRESS', ...productionStatuses] },
          },
          select: {
            ...listSelect,
            photos: {
              where: { status: 'READY' },
              select: {
                kind: true,
                revisionNote: true,
                revisionDoneAt: true,
              },
            },
          },
          orderBy: [{ deliveryDueAt: 'asc' }, { startAt: 'asc' }],
          take: 100,
        }),
        this.prisma.shootBooking.groupBy({
          by: ['status'],
          where: { AND: [scope] },
          _count: { _all: true },
        }),
        photographerStats(this.prisma, profile.id, now),
        this.prisma.shootMessage.count({
          where: {
            booking: { AND: [scope] },
            authorId: { not: user.id },
            createdAt: { gte: new Date(now.getTime() - 2 * DAY) },
          },
        }),
      ]);
    const soon = new Date(now.getTime() + 2 * DAY);
    const strip = <T extends { photos?: unknown }>(item: T) => {
      const { photos: _photos, ...rest } = item;
      return rest;
    };
    const actions = open.flatMap((item) => {
      const previews = item.photos.filter((p) => p.kind === 'PREVIEW').length;
      const finals = item.photos.filter((p) => p.kind === 'FINAL').length;
      const revisions = item.photos.filter(
        (p) => p.revisionNote && !p.revisionDoneAt,
      ).length;
      let action: string | null = null;
      if (item.status === 'IN_PROGRESS') action = 'MARK_SHOT';
      else if (item.status === 'SHOT')
        action = previews ? 'SEND_SELECTION' : 'UPLOAD_PREVIEWS';
      else if (item.status === 'PHOTO_SELECTION' && item.selectionSubmittedAt)
        action = 'START_EDITING';
      else if (item.status === 'EDITING')
        action = revisions
          ? 'RESOLVE_REVISIONS'
          : finals
            ? 'DELIVER'
            : 'UPLOAD_FINALS';
      return action
        ? [{ ...strip(item), action, previews, finals, revisions }]
        : [];
    });
    const startToday = upcoming.filter(
      (item) =>
        item.startAt < tomorrow &&
        ['ASSIGNED', 'CONFIRMED'].includes(item.status),
    );
    const deadlineItems = open
      .filter((item) => item.deliveryDueAt && item.status !== 'IN_PROGRESS')
      .map(strip);
    return {
      profile: {
        id: profile.id,
        displayName: profile.displayName,
        isAvailable: profile.isAvailable,
        maxShootsPerDay: profile.maxShootsPerDay,
      },
      today: upcoming.filter((item) => item.startAt < tomorrow),
      week: upcoming,
      actions: [
        ...startToday.map((item) => ({
          ...item,
          action: 'START_SHOOT',
          previews: 0,
          finals: 0,
          revisions: 0,
        })),
        ...actions,
      ],
      deadlines: {
        overdue: deadlineItems.filter((item) => item.deliveryDueAt! < now),
        dueSoon: deadlineItems.filter(
          (item) => item.deliveryDueAt! >= now && item.deliveryDueAt! <= soon,
        ),
      },
      pipeline: Object.fromEntries(
        statusGroups.map((group) => [group.status, group._count._all]),
      ),
      stats,
      recentMessages: unreadMessages,
    };
  }

  async schedule(user: AuthUser, query: ScheduleQueryDto = {}) {
    const profile = await this.profile(user.id);
    const from = query.from ? new Date(query.from) : new Date();
    const to = query.to ? new Date(query.to) : null;
    if (to && (to <= from || to.getTime() - from.getTime() > 62 * DAY))
      throw new BadRequestException(
        'Khoảng thời gian xem lịch tối đa 62 ngày.',
      );
    const [slots, blocks, bookings] = await Promise.all([
      this.prisma.photographerWeeklyHours.findMany({
        where: { photographerId: profile.id },
        orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
      }),
      this.prisma.photographerTimeBlock.findMany({
        where: {
          photographerId: profile.id,
          endAt: { gte: from },
          ...(to ? { startAt: { lt: to } } : {}),
        },
        orderBy: { startAt: 'asc' },
      }),
      to
        ? this.prisma.shootBooking.findMany({
            where: {
              AND: [this.photographerScope(profile.id)],
              status: { notIn: ['CANCELLED', 'EXPIRED'] },
              startAt: { lt: to },
              endAt: { gt: from },
            },
            select: {
              id: true,
              code: true,
              status: true,
              customerName: true,
              location: true,
              startAt: true,
              endAt: true,
            },
            orderBy: { startAt: 'asc' },
          })
        : Promise.resolve([]),
    ]);
    return {
      slots,
      blocks,
      bookings,
      maxShootsPerDay: profile.maxShootsPerDay,
      isAvailable: profile.isAvailable,
    };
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

  private blockRange(dto: CreateTimeBlockDto) {
    if (dto.kind !== 'DAY_OFF') return range(dto.startAt, dto.endAt, 24 * 30);
    // Days off cover whole local days, from the start day to the end day inclusive.
    const day = (value: string) =>
      /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(`${value}T00:00:00+07:00`)
        : localDayStart(new Date(value));
    const start = day(dto.startAt);
    const lastDay = day(dto.endAt);
    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(lastDay.getTime()) ||
      lastDay < start ||
      lastDay.getTime() - start.getTime() >= 31 * DAY
    )
      throw new BadRequestException(
        'Ngày nghỉ phải hợp lệ và kéo dài tối đa 31 ngày.',
      );
    return { start, end: new Date(lastDay.getTime() + DAY) };
  }

  async addBlock(user: AuthUser, dto: CreateTimeBlockDto) {
    const profile = await this.profile(user.id);
    const { start, end } = this.blockRange(dto);
    const kind = dto.kind ?? 'PERSONAL';
    if (kind === 'PERSONAL' ? start < new Date() : end <= new Date())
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
        select: { code: true, customerName: true, startAt: true },
        orderBy: { startAt: 'asc' },
      });
      if (booking)
        throw new ConflictException(
          `Trùng với buổi chụp ${this.bookingLabel(booking)}. Hãy liên hệ quản trị viên để đổi lịch trước.`,
        );
      const block = await tx.photographerTimeBlock.findFirst({
        where: {
          photographerId: profile.id,
          startAt: { lt: end },
          endAt: { gt: start },
        },
      });
      if (block)
        throw new ConflictException(
          'Khoảng thời gian này trùng với lịch bận hoặc ngày nghỉ đã có.',
        );
      const hold = await tx.resourceHold.findFirst({
        where: {
          resourceKey: `PHOTOGRAPHER:${profile.id}`,
          releasedAt: null,
          expiresAt: { gt: new Date() },
          startAt: { lt: end },
          endAt: { gt: start },
        },
      });
      if (hold)
        throw new ConflictException(
          'Khách hàng đang giữ chỗ trong khoảng này. Vui lòng thử lại sau ít phút.',
        );
      await tx.photographerTimeBlock.create({
        data: {
          photographerId: profile.id,
          kind,
          startAt: start,
          endAt: end,
          reason: dto.reason?.trim() || null,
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
    const q = query.q?.trim();
    const now = new Date();
    const statuses = query.statuses?.length
      ? (query.statuses as ShootStatus[])
      : query.status
        ? [query.status as ShootStatus]
        : null;
    const and: Prisma.ShootBookingWhereInput[] = [];
    if (profileId) and.push(this.photographerScope(profileId));
    if (statuses) and.push({ status: { in: statuses } });
    if (query.from) and.push({ endAt: { gt: new Date(query.from) } });
    if (query.to) and.push({ startAt: { lt: new Date(query.to) } });
    if (query.deadline)
      and.push({
        status: { in: productionStatuses },
        deliveryDueAt:
          query.deadline === 'overdue'
            ? { lt: now }
            : { gte: now, lte: new Date(now.getTime() + 2 * DAY) },
      });
    if (q)
      and.push({
        OR: [
          { code: { contains: q, mode: 'insensitive' } },
          { customerName: { contains: q, mode: 'insensitive' } },
          { location: { contains: q, mode: 'insensitive' } },
          {
            photographer: { displayName: { contains: q, mode: 'insensitive' } },
          },
        ],
      });
    const where: Prisma.ShootBookingWhereInput = and.length ? { AND: and } : {};
    const [rows, total] = await Promise.all([
      this.prisma.shootBooking.findMany({
        where,
        include: bookingListInclude,
        orderBy: [
          query.sort === 'deliveryDueAt'
            ? { deliveryDueAt: { sort: query.order, nulls: 'last' } }
            : { [query.sort]: query.order },
          { id: 'asc' },
        ],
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
            !photographerVisibleStatuses.includes(item.status))))
    )
      throw new NotFoundException('Không tìm thấy công việc.');
    return item;
  }

  async create(user: AuthUser, dto: CreateShootDto) {
    const { start, end } = range(dto.startAt, dto.endAt);
    if (start < new Date())
      throw new BadRequestException('Thời gian chụp phải ở trong tương lai.');
    const addOnIds = dto.addOnIds ?? [];
    if (
      new Set(addOnIds).size !== addOnIds.length ||
      (addOnIds.length && !dto.packageId)
    )
      throw new BadRequestException('Dịch vụ bổ sung không hợp lệ.');
    const created = await this.prisma.$transaction(async (tx) => {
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
        (await shootsOnDay(tx, profile.id, start, occupiedStatuses)) >=
        profile.maxShootsPerDay
      )
        throw new BadRequestException(
          `Nhiếp ảnh gia đã đủ ${profile.maxShootsPerDay} buổi chụp trong ngày này.`,
        );
      const servicePackage = dto.packageId
        ? await tx.servicePackage.findFirst({
            where: {
              id: dto.packageId,
              status: 'PUBLISHED',
              category: { isActive: true },
            },
          })
        : null;
      if (dto.packageId && !servicePackage)
        throw new BadRequestException('Gói chụp không còn nhận đặt lịch.');
      if (
        servicePackage &&
        end.getTime() - start.getTime() !==
          servicePackage.durationMinutes * 60_000
      )
        throw new BadRequestException(
          'Thời lượng không khớp gói chụp. Vui lòng chọn lại khung giờ.',
        );
      if (servicePackage) {
        const localStart = localTime(start);
        const localEnd = localTime(end);
        const openingHours = studio?.openingHours;
        const dayHours =
          openingHours &&
          typeof openingHours === 'object' &&
          !Array.isArray(openingHours)
            ? parseStudioHours(
                (openingHours as Record<string, unknown>)[
                  WEEKDAYS[localStart.weekday]
                ],
              )
            : null;
        if (
          !dayHours ||
          localStart.day !== localEnd.day ||
          localStart.minute < dayHours.start ||
          localEnd.minute > dayHours.end
        )
          throw new BadRequestException(
            'Khung giờ nằm ngoài giờ hoạt động của studio.',
          );
      }
      const addOns = addOnIds.length
        ? await tx.serviceAddOn.findMany({
            where: {
              id: { in: addOnIds },
              packageId: servicePackage!.id,
              isActive: true,
            },
          })
        : [];
      if (addOns.length !== addOnIds.length)
        throw new BadRequestException('Dịch vụ bổ sung không còn áp dụng.');
      const totalPriceVnd = servicePackage
        ? servicePackage.priceVnd +
          addOns.reduce((sum, addOn) => sum + addOn.priceVnd, 0)
        : null;
      if (totalPriceVnd !== null && totalPriceVnd > 2_000_000_000)
        throw new BadRequestException('Tổng giá trị đơn vượt giới hạn.');
      const customer = dto.customerId
        ? await tx.user.findFirst({
            where: { id: dto.customerId, role: 'CUSTOMER', status: 'ACTIVE' },
          })
        : null;
      if (dto.customerId && !customer)
        throw new BadRequestException('Tài khoản khách hàng không hợp lệ.');
      const deliveryDays = servicePackage?.deliveryDays ?? 7;
      return tx.shootBooking.create({
        data: {
          ...(servicePackage
            ? { code: `LM-${randomBytes(6).toString('hex').toUpperCase()}` }
            : {}),
          customerId: customer?.id,
          photographerId: profile.id,
          packageId: dto.packageId,
          packageNameSnapshot: servicePackage?.name,
          basePriceSnapshotVnd: servicePackage?.priceVnd,
          priceSnapshotVnd: totalPriceVnd,
          depositSnapshotVnd: servicePackage ? 0 : null,
          durationSnapshotMinutes: servicePackage?.durationMinutes,
          depositPercentSnapshot: servicePackage ? 0 : null,
          bookingBufferSnapshotMinutes: servicePackage
            ? (studio?.bookingBufferMinutes ?? 0)
            : null,
          depositPolicySnapshot: null,
          reschedulePolicySnapshot: servicePackage
            ? studio?.reschedulePolicy
            : null,
          rescheduleCutoffHoursSnapshot: servicePackage
            ? (studio?.rescheduleCutoffHours ?? 0)
            : null,
          cancellationPolicySnapshot: servicePackage
            ? 'Hủy trước buổi chụp không phát sinh phí thanh toán.'
            : null,
          cancellationTiersSnapshot: servicePackage ? [] : undefined,
          addOns: {
            create: addOns.map((addOn) => ({
              addOnId: addOn.id,
              nameSnapshot: addOn.name,
              priceSnapshotVnd: addOn.priceVnd,
            })),
          },
          deliveryDaysSnapshot: deliveryDays,
          deliveryDueAt: deliveryDueAt(start, deliveryDays),
          deliveredPhotoSnapshotCount: servicePackage?.deliveredPhotoCount,
          editedPhotoSnapshotCount: servicePackage?.editedPhotoCount,
          checklist: { create: DEFAULT_CHECKLIST },
          createdById: user.id,
          customerName: dto.customerName.trim(),
          customerEmail:
            dto.customerEmail?.trim().toLowerCase() || customer?.email,
          customerPhone: dto.customerPhone?.trim() || customer?.phone,
          location: dto.location.trim(),
          note: dto.note?.trim(),
          startAt: start,
          endAt: end,
          status: servicePackage ? 'CONFIRMED' : 'ASSIGNED',
          history: {
            create: {
              actorId: user.id,
              toStatus: servicePackage ? 'CONFIRMED' : 'ASSIGNED',
            },
          },
        },
        include: bookingInclude,
      });
    });
    await this.notifications.notify({
      type: 'SHOOT_ASSIGNED',
      title: 'Bạn có buổi chụp mới',
      body: `Buổi chụp ${this.bookingLabel(created)} tại ${created.location} đã được phân công cho bạn.`,
      bookingId: created.id,
      links: bookingLinks(created.id),
      recipients: { PHOTOGRAPHER: [created.photographer.userId] },
      email: true,
    });
    return created;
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
    if (
      (await shootsOnDay(
        tx,
        photographerId,
        booking.startAt,
        occupiedStatuses,
        booking.id,
      )) >= profile.maxShootsPerDay
    )
      return null;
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
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${id}::uuid FOR UPDATE`;
      const booking = await tx.shootBooking.findUnique({
        where: { id },
        include: { photographer: { select: { userId: true } } },
      });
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
      await tx.shootActivity.create({
        data: {
          bookingId: id,
          actorId: user.id,
          type: 'PHOTOGRAPHER_CHANGED',
          message: `Đổi nhiếp ảnh gia từ ${previous.displayName} sang ${candidate.displayName}.`,
        },
      });
      const updated = await tx.shootBooking.findUniqueOrThrow({
        where: { id },
        include: bookingInclude,
      });
      return { updated, previousUserId: booking.photographer.userId };
    });
    const { updated, previousUserId } = result;
    const label = this.bookingLabel(updated);
    const visible =
      updated.customerId === null ||
      photographerVisibleStatuses.includes(updated.status);
    await this.notifications.notify({
      type: 'SHOOT_REASSIGNED',
      title: 'Buổi chụp đã được chuyển cho người khác',
      body: `Buổi chụp ${label} không còn do bạn phụ trách.`,
      recipients: { PHOTOGRAPHER: [previousUserId] },
      email: true,
    });
    if (visible)
      await this.notifications.notify({
        type: 'SHOOT_ASSIGNED',
        title: 'Bạn có buổi chụp mới',
        body: `Buổi chụp ${label} tại ${updated.location} đã được phân công cho bạn.`,
        bookingId: id,
        links: bookingLinks(id),
        recipients: { PHOTOGRAPHER: [updated.photographer.userId] },
        email: true,
      });
    return updated;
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
      const cancelled = await this.prisma.shootBooking.findUniqueOrThrow({
        where: { id },
        include: bookingInclude,
      });
      await this.notifyStatus(user, cancelled, 'CANCELLED');
      return cancelled;
    }
    const updated = await this.prisma.$transaction(async (tx) => {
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
      if (
        item.status === 'SHOT' &&
        ['PHOTO_SELECTION', 'EDITING'].includes(next) &&
        item.priceSnapshotVnd &&
        item.depositSnapshotVnd === 0
      ) {
        const paid = await tx.payment.aggregate({
          where: { bookingId: id, kind: 'FINAL', status: 'SUCCEEDED' },
          _sum: { receivedVnd: true },
        });
        if ((paid._sum.receivedVnd ?? 0) < item.priceSnapshotVnd)
          throw new BadRequestException(
            'Khách cần thanh toán toàn bộ qua QR trước khi tiếp tục xử lý ảnh.',
          );
      }
      const ready = item.photos.filter((p) => p.status === 'READY');
      if (
        next === 'IN_PROGRESS' &&
        item.startAt.getTime() - Date.now() > 2 * 3600000
      )
        throw new BadRequestException(
          'Chỉ có thể bắt đầu buổi chụp trong vòng 2 giờ trước giờ hẹn.',
        );
      if (
        next === 'PHOTO_SELECTION' &&
        !ready.some((p) => p.kind === 'PREVIEW')
      )
        throw new BadRequestException(
          'Hãy tải ít nhất một ảnh preview trước khi gửi khách chọn.',
        );
      if (
        next === 'EDITING' &&
        item.status === 'PHOTO_SELECTION' &&
        !item.selectionSubmittedAt
      )
        throw new BadRequestException(
          'Khách hàng chưa gửi danh sách ảnh đã chọn.',
        );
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
        (!ready.some((p) => p.kind === 'FINAL') ||
          ready.some((p) => p.revisionNote && !p.revisionDoneAt))
      )
        throw new BadRequestException(
          'Cần ít nhất một ảnh thành phẩm hợp lệ và không còn yêu cầu chỉnh sửa trước khi bàn giao.',
        );
      const now = new Date();
      const updated = await tx.shootBooking.update({
        where: { id },
        data: {
          status: next,
          ...(next === 'DELIVERED' && !item.deliveredAt
            ? { deliveredAt: now }
            : {}),
        },
        include: bookingInclude,
      });
      if (next === 'CANCELLED') {
        await tx.payment.updateMany({
          where: { bookingId: id, kind: 'DEPOSIT', status: 'PENDING' },
          data: { status: 'EXPIRED' },
        });
        await tx.resourceHold.updateMany({
          where: { bookingId: id, releasedAt: null },
          data: { releasedAt: now },
        });
      }
      if (next === 'CANCELLED' && item.status === 'RESCHEDULE_REQUESTED') {
        await tx.bookingRescheduleRequest.updateMany({
          where: { bookingId: id, status: 'PENDING' },
          data: {
            status: 'CANCELLED',
            decisionReason: 'Quản trị viên hủy đơn.',
            decidedById: user.id,
            decidedAt: now,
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
    await this.notifyStatus(user, updated, next);
    return updated;
  }

  private async notifyStatus(
    actor: AuthUser,
    booking: {
      id: string;
      code: string | null;
      customerName: string;
      startAt: Date;
      customerId: string | null;
      location: string;
      photographer: { userId: string; displayName: string };
    },
    next: ShootStatus,
  ) {
    const label = this.bookingLabel(booking);
    const links = bookingLinks(booking.id);
    const customer = booking.customerId ? [booking.customerId] : [];
    const admins = await this.notifications.adminIds();
    const base = { bookingId: booking.id, links, exceptUserId: actor.id };
    if (next === 'CONFIRMED') {
      await this.notifications.notify({
        ...base,
        type: 'SHOOT_ASSIGNED',
        title: 'Bạn có buổi chụp mới',
        body: `Buổi chụp ${label} tại ${booking.location} đã được xác nhận và phân công cho bạn.`,
        recipients: { PHOTOGRAPHER: [booking.photographer.userId] },
        email: true,
      });
      return;
    }
    if (next === 'PHOTO_SELECTION') {
      await this.notifications.notify({
        ...base,
        type: 'SELECTION_READY',
        title: 'Ảnh preview đã sẵn sàng để chọn',
        body: `${booking.photographer.displayName} đã tải ảnh preview cho buổi chụp ${label}. Hãy chọn những tấm bạn muốn hậu kỳ.`,
        recipients: { CUSTOMER: customer, ADMIN: admins },
        email: true,
      });
      return;
    }
    if (next === 'DELIVERED') {
      await this.notifications.notify({
        ...base,
        type: 'DELIVERY_READY',
        title: 'Ảnh thành phẩm đã được bàn giao',
        body: `Ảnh thành phẩm của buổi chụp ${label} đã sẵn sàng. Hãy xem, yêu cầu chỉnh sửa nếu cần hoặc xác nhận hoàn tất.`,
        recipients: { CUSTOMER: customer, ADMIN: admins },
        email: true,
      });
      return;
    }
    await this.notifications.notify({
      ...base,
      type: 'SHOOT_STATUS',
      title: `Buổi chụp ${statusLabels[next] ?? next.toLowerCase()}`,
      body: `Buổi chụp ${label} chuyển sang trạng thái ${statusLabels[next] ?? next}.`,
      recipients: {
        PHOTOGRAPHER: [booking.photographer.userId],
        ADMIN: actor.role === 'ADMIN' ? [] : admins,
        CUSTOMER: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(next)
          ? customer
          : [],
      },
      email: next === 'CANCELLED',
    });
  }

  async startPhoto(
    user: AuthUser,
    bookingId: string,
    dto: ShootPhotoUploadDto,
  ) {
    const booking = await this.get(user, bookingId);
    const previewOpen =
      booking.status === 'SHOT' ||
      (booking.status === 'PHOTO_SELECTION' && !booking.selectionSubmittedAt);
    if (dto.kind === 'PREVIEW' ? !previewOpen : booking.status !== 'EDITING')
      throw new BadRequestException(
        dto.kind === 'PREVIEW'
          ? 'Chỉ tải ảnh preview sau buổi chụp và trước khi khách gửi lựa chọn.'
          : 'Chỉ tải ảnh thành phẩm trong giai đoạn hậu kỳ.',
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
    if (
      photo.status !== 'PENDING' ||
      photo.uploaderUserId !== user.id ||
      photo.uploadExpiresAt < new Date()
    )
      throw new BadRequestException('Lượt tải ảnh đã hết hạn hoặc hoàn tất.');
    await this.storage.verifyImage(
      photo.objectKey,
      photo.contentType,
      photo.sizeBytes,
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.shootPhoto.update({
        where: { id: photoId },
        data: { status: 'READY' },
      });
      await this.logUpload(tx, bookingId, user.id, photo.kind);
    });
    return this.get(user, bookingId);
  }

  /** Groups a burst of uploads into one activity entry instead of one per photo. */
  private async logUpload(
    tx: Prisma.TransactionClient,
    bookingId: string,
    actorId: string,
    kind: 'PREVIEW' | 'FINAL',
  ) {
    const label = kind === 'PREVIEW' ? 'ảnh preview' : 'ảnh thành phẩm';
    const recent = await tx.shootActivity.findFirst({
      where: {
        bookingId,
        actorId,
        type: 'PHOTOS_UPLOADED',
        message: { endsWith: label },
        createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    const count = Number(recent?.message.match(/(\d+)/)?.[1] ?? 0) + 1;
    const message = `Đã tải lên ${count} ${label}`;
    if (recent)
      await tx.shootActivity.update({
        where: { id: recent.id },
        data: { message },
      });
    else
      await tx.shootActivity.create({
        data: { bookingId, actorId, type: 'PHOTOS_UPLOADED', message },
      });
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
    if (photo.selected)
      throw new BadRequestException('Không thể xóa ảnh khách đã chọn.');
    if (photo.revisionNote && !photo.revisionDoneAt)
      throw new BadRequestException(
        'Không thể xóa ảnh đang có yêu cầu chỉnh sửa.',
      );
    await this.storage.remove(photo.objectKey);
    await this.prisma.$transaction(async (tx) => {
      await tx.shootPhoto.delete({ where: { id: photoId } });
      if (photo.status === 'READY')
        await tx.shootActivity.create({
          data: {
            bookingId,
            actorId: user.id,
            type: 'PHOTO_REMOVED',
            message: `Đã xóa ảnh ${photo.originalName}`,
          },
        });
    });
    return { ok: true };
  }

  /**
   * Records a revision request on a delivered final photo. Callers must have
   * checked that `user` may act on the booking.
   */
  async requestRevision(
    user: AuthUser,
    bookingId: string,
    photoId: string,
    note: string,
  ) {
    const trimmed = note.trim();
    if (trimmed.length < 2)
      throw new BadRequestException('Vui lòng mô tả yêu cầu chỉnh sửa.');
    const booking = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
      const current = await tx.shootBooking.findUniqueOrThrow({
        where: { id: bookingId },
        include: {
          photographer: { select: { userId: true, displayName: true } },
        },
      });
      const allowed =
        current.status === 'DELIVERED' ||
        (user.role === 'ADMIN' && current.status === 'EDITING');
      if (!allowed)
        throw new BadRequestException('Chưa thể yêu cầu chỉnh sửa ảnh.');
      const photo = await tx.shootPhoto.findFirst({
        where: { id: photoId, bookingId, status: 'READY', kind: 'FINAL' },
      });
      if (!photo) throw new NotFoundException('Không tìm thấy ảnh thành phẩm.');
      if (photo.revisionNote && !photo.revisionDoneAt)
        throw new ConflictException('Ảnh này đang chờ xử lý chỉnh sửa.');
      await tx.shootPhoto.update({
        where: { id: photoId },
        data: {
          revisionNote: trimmed,
          revisionRequestedAt: new Date(),
          revisionRequestedBy: user.id,
          revisionDoneAt: null,
        },
      });
      await tx.shootActivity.create({
        data: {
          bookingId,
          actorId: user.id,
          type: 'REVISION_REQUESTED',
          message: `Yêu cầu chỉnh sửa ${photo.originalName}: ${trimmed}`,
        },
      });
      if (current.status === 'DELIVERED') {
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
            reason: 'Yêu cầu chỉnh sửa ảnh',
          },
        });
      }
      return current;
    });
    await this.notifications.notify({
      type: 'REVISION_REQUESTED',
      title: 'Có yêu cầu chỉnh sửa ảnh',
      body: `${user.name} yêu cầu chỉnh sửa ảnh của buổi chụp ${this.bookingLabel(booking)}: ${trimmed}`,
      bookingId,
      links: bookingLinks(bookingId),
      recipients: {
        PHOTOGRAPHER: [booking.photographer.userId],
        ADMIN: user.role === 'ADMIN' ? [] : await this.notifications.adminIds(),
      },
      exceptUserId: user.id,
      email: true,
    });
    return { ok: true };
  }

  async resolveRevision(user: AuthUser, bookingId: string, photoId: string) {
    const booking = await this.get(user, bookingId);
    if (booking.status !== 'EDITING')
      throw new BadRequestException('Công việc không ở giai đoạn chỉnh sửa.');
    const photo = await this.prisma.shootPhoto.findFirst({
      where: { id: photoId, bookingId, status: 'READY' },
    });
    if (!photo?.revisionNote || photo.revisionDoneAt)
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
    await this.prisma.$transaction([
      this.prisma.shootPhoto.update({
        where: { id: photoId },
        data: { revisionDoneAt: new Date() },
      }),
      this.prisma.shootActivity.create({
        data: {
          bookingId,
          actorId: user.id,
          type: 'REVISION_RESOLVED',
          message: `Đã xử lý yêu cầu chỉnh sửa ${photo.originalName}`,
        },
      }),
    ]);
    return this.get(user, bookingId);
  }
}
