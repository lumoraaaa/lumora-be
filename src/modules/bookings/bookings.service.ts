import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import type { Prisma, ShootStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  bufferedInterval,
  parseStudioHours,
} from '../availability/availability.service.js';
import { readTiers } from './cancellation-policy.js';
import { shootsOnDay } from '../shoots/photographer-stats.js';
import { DEFAULT_CHECKLIST } from '../workspace/checklist-template.js';
import type {
  CreateBookingDto,
  CustomerBookingQueryDto,
  DecideRescheduleDto,
  RequestRescheduleDto,
} from './bookings.dto.js';

/** Customer-facing groups of booking statuses (tabs in the account area). */
export const customerBookingGroups: Record<
  'upcoming' | 'production' | 'done' | 'closed',
  ShootStatus[]
> = {
  upcoming: [
    'PENDING_DEPOSIT',
    'DEPOSIT_PAID',
    'ASSIGNED',
    'CONFIRMED',
    'RESCHEDULE_REQUESTED',
    'IN_PROGRESS',
  ],
  production: ['SHOT', 'PHOTO_SELECTION', 'EDITING', 'DELIVERED'],
  done: ['COMPLETED'],
  closed: ['CANCELLED', 'EXPIRED'],
};

const MINUTE = 60_000;
const HOLD_MINUTES = 15;
const BLOCKING_STATUSES = [
  'ASSIGNED',
  'DEPOSIT_PAID',
  'CONFIRMED',
  'RESCHEDULE_REQUESTED',
  'IN_PROGRESS',
  'SHOT',
  'PHOTO_SELECTION',
  'EDITING',
  'DELIVERED',
] as const;
const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
export const bookingSelect = {
  id: true,
  code: true,
  status: true,
  packageId: true,
  packageNameSnapshot: true,
  priceSnapshotVnd: true,
  basePriceSnapshotVnd: true,
  depositSnapshotVnd: true,
  durationSnapshotMinutes: true,
  deliveredPhotoSnapshotCount: true,
  editedPhotoSnapshotCount: true,
  depositPercentSnapshot: true,
  depositPolicySnapshot: true,
  reschedulePolicySnapshot: true,
  rescheduleCutoffHoursSnapshot: true,
  cancellationPolicySnapshot: true,
  cancellationTiersSnapshot: true,
  cancelledAt: true,
  cancelledBy: true,
  cancellationReason: true,
  cancellationRefundPercent: true,
  cancellationFeeVnd: true,
  cancellationRefundVnd: true,
  customerName: true,
  customerEmail: true,
  location: true,
  note: true,
  startAt: true,
  endAt: true,
  holdExpiresAt: true,
  deliveryDueAt: true,
  deliveredAt: true,
  selectionSubmittedAt: true,
  customerApprovedAt: true,
  photographer: { select: { displayName: true } },
  addOns: {
    select: {
      id: true,
      addOnId: true,
      nameSnapshot: true,
      priceSnapshotVnd: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
  createdAt: true,
  history: {
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      reason: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
  rescheduleRequests: {
    select: {
      id: true,
      previousStatus: true,
      requestedStartAt: true,
      requestedEndAt: true,
      reason: true,
      status: true,
      decisionReason: true,
      decidedAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' as const },
  },
} as const;

function localTime(value: Date) {
  const date = new Date(value.getTime() + 7 * 60 * MINUTE);
  return {
    day: date.toISOString().slice(0, 10),
    weekday: date.getUTCDay(),
    minute: date.getUTCHours() * 60 + date.getUTCMinutes(),
    seconds: date.getUTCSeconds(),
    milliseconds: date.getUTCMilliseconds(),
  };
}

@Injectable()
export class BookingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingsService.name);
  private expiryTimer?: ReturnType<typeof setInterval>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.expiryTimer = setInterval(() => {
      void this.expireDue().catch((error: unknown) => {
        this.logger.error('Unable to expire booking holds', error);
      });
    }, 30_000);
    this.expiryTimer.unref();
  }

  onModuleDestroy() {
    if (this.expiryTimer) clearInterval(this.expiryTimer);
  }

  async expireDue() {
    for (;;) {
      const now = new Date();
      const due = await this.prisma.shootBooking.findMany({
        where: {
          holdExpiresAt: { lte: now },
          OR: [
            { status: 'PENDING_DEPOSIT' },
            {
              status: 'RESCHEDULE_REQUESTED',
              rescheduleRequests: {
                some: { status: 'PENDING', previousStatus: 'PENDING_DEPOSIT' },
              },
            },
          ],
        },
        select: { id: true },
        orderBy: { holdExpiresAt: 'asc' },
        take: 100,
      });
      if (!due.length) return;
      for (const item of due) {
        await this.prisma.$transaction(async (tx) => {
          const current = await tx.shootBooking.findUnique({
            where: { id: item.id },
            select: {
              status: true,
              rescheduleRequests: {
                where: { status: 'PENDING' },
                select: { id: true, previousStatus: true },
                take: 1,
              },
            },
          });
          if (!current) return;
          if (
            current.status !== 'PENDING_DEPOSIT' &&
            !(
              current.status === 'RESCHEDULE_REQUESTED' &&
              current.rescheduleRequests[0]?.previousStatus ===
                'PENDING_DEPOSIT'
            )
          )
            return;
          const changed = await tx.shootBooking.updateMany({
            where: {
              id: item.id,
              status: current.status,
              holdExpiresAt: { lte: now },
            },
            data: { status: 'EXPIRED' },
          });
          if (!changed.count) return;
          if (current.status === 'RESCHEDULE_REQUESTED')
            await tx.bookingRescheduleRequest.updateMany({
              where: { bookingId: item.id, status: 'PENDING' },
              data: {
                status: 'EXPIRED',
                decisionReason: 'Hết hạn giữ chỗ trước khi xử lý đổi lịch.',
                decidedAt: now,
              },
            });
          await tx.payment.updateMany({
            where: { bookingId: item.id, kind: 'DEPOSIT', status: 'PENDING' },
            data: { status: 'EXPIRED' },
          });
          await tx.resourceHold.updateMany({
            where: { bookingId: item.id, releasedAt: null },
            data: { releasedAt: now },
          });
          await tx.shootStatusHistory.create({
            data: {
              bookingId: item.id,
              fromStatus: current.status,
              toStatus: 'EXPIRED',
              reason: 'Hết hạn giữ chỗ 15 phút.',
            },
          });
        });
      }
      if (due.length < 100) return;
    }
  }

  async create(user: AuthUser, dto: CreateBookingDto) {
    const startAt = new Date(dto.startAt);
    if (!Number.isFinite(startAt.getTime()))
      throw new BadRequestException('Thời gian chụp không hợp lệ.');
    const local = localTime(startAt);
    const location = dto.location.trim();
    const note = dto.note?.trim() || null;
    const addOnIds = [...(dto.addOnIds ?? [])].sort();
    if (new Set(addOnIds).size !== addOnIds.length)
      throw new BadRequestException('Dịch vụ bổ sung bị trùng.');
    const idempotencyKey = dto.idempotencyKey.trim();
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          packageId: dto.packageId,
          startAt: startAt.toISOString(),
          location,
          note,
          addOnIds,
        }),
      )
      .digest('hex');
    await this.expireDue();

    const existingResult = async () => {
      const existing = await this.prisma.shootBooking.findFirst({
        where: { customerId: user.id, idempotencyKey },
        select: { ...bookingSelect, requestHash: true },
      });
      if (!existing) return null;
      if (existing.requestHash !== requestHash)
        throw new ConflictException(
          'Khóa gửi lại đã được dùng cho yêu cầu khác.',
        );
      const { requestHash: _hash, ...safe } = existing;
      return safe;
    };

    const alreadyCreated = await existingResult();
    if (alreadyCreated) return alreadyCreated;
    if (
      startAt <= new Date() ||
      local.minute % 30 ||
      local.seconds ||
      local.milliseconds
    )
      throw new BadRequestException(
        'Chọn một khung giờ trống trong tương lai.',
      );

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`CUSTOMER:${user.id}:${idempotencyKey}`}))`;
        const previous = await tx.shootBooking.findFirst({
          where: { customerId: user.id, idempotencyKey },
          select: { ...bookingSelect, requestHash: true },
        });
        if (previous) {
          if (previous.requestHash !== requestHash)
            throw new ConflictException(
              'Khóa gửi lại đã được dùng cho yêu cầu khác.',
            );
          const { requestHash: _hash, ...safe } = previous;
          return safe;
        }

        const servicePackage = await tx.servicePackage.findFirst({
          where: {
            id: dto.packageId,
            status: 'PUBLISHED',
            category: { isActive: true },
          },
        });
        if (!servicePackage)
          throw new NotFoundException('Không tìm thấy gói chụp công khai.');
        const addOns = addOnIds.length
          ? await tx.serviceAddOn.findMany({
              where: {
                id: { in: addOnIds },
                packageId: servicePackage.id,
                isActive: true,
              },
              orderBy: { id: 'asc' },
            })
          : [];
        if (addOns.length !== addOnIds.length)
          throw new BadRequestException(
            'Dịch vụ bổ sung không còn áp dụng cho gói này.',
          );
        const totalPriceVnd =
          servicePackage.priceVnd +
          addOns.reduce((sum, addOn) => sum + addOn.priceVnd, 0);
        if (totalPriceVnd > 2_000_000_000)
          throw new BadRequestException('Tổng giá trị đơn vượt giới hạn.');
        const studio = await tx.studioSettings.findUnique({
          where: { id: 'lumora' },
        });
        const hoursObject = studio?.openingHours;
        const hours =
          hoursObject &&
          typeof hoursObject === 'object' &&
          !Array.isArray(hoursObject)
            ? parseStudioHours(
                (hoursObject as Record<string, unknown>)[
                  WEEKDAYS[local.weekday]
                ],
              )
            : null;
        const endAt = new Date(
          startAt.getTime() + servicePackage.durationMinutes * MINUTE,
        );
        const endLocal = localTime(endAt);
        if (
          !hours ||
          local.day !== endLocal.day ||
          local.minute < hours.start ||
          endLocal.minute > hours.end ||
          servicePackage.durationMinutes <= 0
        )
          throw new BadRequestException(
            'Khung giờ nằm ngoài giờ hoạt động của studio.',
          );

        const bufferMinutes = studio?.bookingBufferMinutes ?? 0;
        const holdInterval = bufferedInterval(startAt, endAt, bufferMinutes);
        const profiles = await tx.photographerProfile.findMany({
          where: {
            isAvailable: true,
            user: { status: 'ACTIVE' },
            weeklyHours: { some: { weekday: local.weekday } },
          },
          select: {
            id: true,
            maxShootsPerDay: true,
            weeklyHours: {
              where: { weekday: local.weekday },
              select: { startMinute: true, endMinute: true },
            },
          },
          orderBy: { id: 'asc' },
        });
        for (const profile of profiles) {
          if (
            !profile.weeklyHours.some(
              (shift) =>
                shift.startMinute <= local.minute &&
                endLocal.minute <= shift.endMinute,
            )
          )
            continue;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${profile.id}))`;
          const blocked = await tx.photographerTimeBlock.findFirst({
            where: {
              photographerId: profile.id,
              startAt: { lt: endAt },
              endAt: { gt: startAt },
            },
            select: { id: true },
          });
          const shoot = await tx.shootBooking.findFirst({
            where: {
              photographerId: profile.id,
              status: { in: [...BLOCKING_STATUSES] },
              startAt: {
                lt: new Date(endAt.getTime() + bufferMinutes * MINUTE),
              },
              endAt: {
                gt: new Date(startAt.getTime() - bufferMinutes * MINUTE),
              },
            },
            select: { id: true },
          });
          const hold = await tx.resourceHold.findFirst({
            where: {
              resourceKey: `PHOTOGRAPHER:${profile.id}`,
              releasedAt: null,
              expiresAt: { gt: new Date() },
              startAt: { lt: holdInterval.endAt },
              endAt: { gt: holdInterval.startAt },
            },
            select: { id: true },
          });
          if (blocked || shoot || hold) continue;
          if (
            (await shootsOnDay(tx, profile.id, startAt, [
              ...BLOCKING_STATUSES,
            ])) >= profile.maxShootsPerDay
          )
            continue;
          const expiresAt = new Date(Date.now() + HOLD_MINUTES * MINUTE);
          return tx.shootBooking.create({
            data: {
              code: `LM-${randomBytes(6).toString('hex').toUpperCase()}`,
              customerId: user.id,
              createdById: user.id,
              photographerId: profile.id,
              packageId: servicePackage.id,
              idempotencyKey,
              requestHash,
              customerName: user.name,
              customerEmail: user.email,
              location,
              note,
              startAt,
              endAt,
              status: 'PENDING_DEPOSIT',
              packageNameSnapshot: servicePackage.name,
              basePriceSnapshotVnd: servicePackage.priceVnd,
              priceSnapshotVnd: totalPriceVnd,
              depositSnapshotVnd: Math.round(
                (totalPriceVnd * servicePackage.depositPercent) / 100,
              ),
              addOns: {
                create: addOns.map((addOn) => ({
                  addOnId: addOn.id,
                  nameSnapshot: addOn.name,
                  priceSnapshotVnd: addOn.priceVnd,
                })),
              },
              durationSnapshotMinutes: servicePackage.durationMinutes,
              deliveryDaysSnapshot: servicePackage.deliveryDays,
              deliveryDueAt: new Date(
                startAt.getTime() + servicePackage.deliveryDays * 1440 * MINUTE,
              ),
              checklist: { create: DEFAULT_CHECKLIST },
              deliveredPhotoSnapshotCount: servicePackage.deliveredPhotoCount,
              editedPhotoSnapshotCount: servicePackage.editedPhotoCount,
              depositPercentSnapshot: servicePackage.depositPercent,
              bookingBufferSnapshotMinutes: bufferMinutes,
              depositPolicySnapshot: studio?.depositPolicy,
              reschedulePolicySnapshot: studio?.reschedulePolicy,
              rescheduleCutoffHoursSnapshot: studio?.rescheduleCutoffHours ?? 0,
              cancellationPolicySnapshot: studio?.cancellationPolicy,
              cancellationTiersSnapshot: readTiers(studio?.cancellationTiers),
              holdExpiresAt: expiresAt,
              history: {
                create: { actorId: user.id, toStatus: 'PENDING_DEPOSIT' },
              },
              hold: {
                create: {
                  resourceKey: `PHOTOGRAPHER:${profile.id}`,
                  startAt: holdInterval.startAt,
                  endAt: holdInterval.endAt,
                  expiresAt,
                },
              },
            },
            select: bookingSelect,
          });
        }
        throw new ConflictException(
          'SLOT_TAKEN: Khung giờ đã hết chỗ. Vui lòng chọn giờ khác.',
        );
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P2002') {
        const previous = await existingResult();
        if (previous) return previous;
      }
      if (code === 'P2004' || code === '23P01')
        throw new ConflictException(
          'SLOT_TAKEN: Khung giờ đã hết chỗ. Vui lòng chọn giờ khác.',
        );
      throw error;
    }
  }

  async list(user: AuthUser, query: CustomerBookingQueryDto) {
    await this.expireDue();
    const q = query.q?.trim();
    const where: Prisma.ShootBookingWhereInput = {
      customerId: user.id,
      ...(query.group
        ? { status: { in: customerBookingGroups[query.group] } }
        : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: 'insensitive' } },
              { packageNameSnapshot: { contains: q, mode: 'insensitive' } },
              { location: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.shootBooking.findMany({
        where,
        select: bookingSelect,
        orderBy:
          query.group === 'upcoming'
            ? [{ startAt: 'asc' }, { id: 'asc' }]
            : [{ startAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.shootBooking.count({ where }),
    ]);
    return { rows, total };
  }

  async get(user: AuthUser, id: string) {
    await this.expireDue();
    const booking = await this.prisma.shootBooking.findFirst({
      where: { id, customerId: user.id },
      select: bookingSelect,
    });
    if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
    return booking;
  }

  async requestReschedule(
    user: AuthUser,
    id: string,
    dto: RequestRescheduleDto,
  ) {
    await this.expireDue();
    if (dto.reason.trim().length < 2)
      throw new BadRequestException('Vui lòng nhập lý do đổi lịch.');
    const requestedStartAt = new Date(dto.requestedStartAt);
    if (!Number.isFinite(requestedStartAt.getTime()))
      throw new BadRequestException('Thời gian đề xuất không hợp lệ.');
    const local = localTime(requestedStartAt);
    if (local.minute % 30 || local.seconds || local.milliseconds)
      throw new BadRequestException('Giờ đề xuất phải căn mốc 30 phút.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${id}::uuid FOR UPDATE`;
      const booking = await tx.shootBooking.findFirst({
        where: { id, customerId: user.id },
      });
      if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
      if (
        !(
          ['PENDING_DEPOSIT', 'DEPOSIT_PAID', 'CONFIRMED'] as ShootStatus[]
        ).includes(booking.status)
      )
        throw new BadRequestException(
          'Đơn không thể yêu cầu đổi lịch lúc này.',
        );
      const now = new Date();
      const cutoffMs =
        (booking.rescheduleCutoffHoursSnapshot ?? 0) * 60 * MINUTE;
      if (
        booking.startAt.getTime() - now.getTime() <= cutoffMs ||
        requestedStartAt.getTime() - now.getTime() <= cutoffMs
      )
        throw new BadRequestException('Đã quá thời hạn yêu cầu đổi lịch.');
      if (
        booking.status === 'PENDING_DEPOSIT' &&
        (!booking.holdExpiresAt || booking.holdExpiresAt <= now)
      )
        throw new BadRequestException('Lượt giữ chỗ đã hết hạn.');
      if (requestedStartAt.getTime() === booking.startAt.getTime())
        throw new BadRequestException('Hãy chọn thời gian khác lịch hiện tại.');
      const duration =
        booking.durationSnapshotMinutes ??
        (booking.endAt.getTime() - booking.startAt.getTime()) / MINUTE;
      const requestedEndAt = new Date(
        requestedStartAt.getTime() + duration * MINUTE,
      );
      await tx.bookingRescheduleRequest.create({
        data: {
          bookingId: id,
          previousStatus: booking.status,
          requestedStartAt,
          requestedEndAt,
          reason: dto.reason.trim(),
        },
      });
      await tx.shootBooking.update({
        where: { id },
        data: { status: 'RESCHEDULE_REQUESTED' },
      });
      await tx.shootStatusHistory.create({
        data: {
          bookingId: id,
          actorId: user.id,
          fromStatus: booking.status,
          toStatus: 'RESCHEDULE_REQUESTED',
          reason: `Đề xuất đổi sang ${requestedStartAt.toISOString()}. ${dto.reason.trim()}`,
        },
      });
      return tx.shootBooking.findUniqueOrThrow({
        where: { id },
        select: bookingSelect,
      });
    });
  }

  async decideReschedule(user: AuthUser, id: string, dto: DecideRescheduleDto) {
    await this.expireDue();
    if (dto.reason.trim().length < 2)
      throw new BadRequestException('Vui lòng nhập lý do xử lý.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${id}::uuid FOR UPDATE`;
        const booking = await tx.shootBooking.findUnique({ where: { id } });
        if (!booking)
          throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
        const request = await tx.bookingRescheduleRequest.findFirst({
          where: { bookingId: id, status: 'PENDING' },
          orderBy: { createdAt: 'desc' },
        });
        if (booking.status !== 'RESCHEDULE_REQUESTED' || !request)
          throw new BadRequestException('Không có yêu cầu đổi lịch đang chờ.');
        const now = new Date();
        if (
          request.previousStatus === 'PENDING_DEPOSIT' &&
          (!booking.holdExpiresAt || booking.holdExpiresAt <= now)
        )
          throw new BadRequestException('Lượt giữ chỗ đã hết hạn.');

        if (dto.decision === 'REJECTED') {
          await tx.bookingRescheduleRequest.update({
            where: { id: request.id },
            data: {
              status: 'REJECTED',
              decisionReason: dto.reason.trim(),
              decidedById: user.id,
              decidedAt: now,
            },
          });
          await tx.shootBooking.update({
            where: { id },
            data: { status: request.previousStatus },
          });
          await tx.shootStatusHistory.create({
            data: {
              bookingId: id,
              actorId: user.id,
              fromStatus: 'RESCHEDULE_REQUESTED',
              toStatus: request.previousStatus,
              reason: `Từ chối đổi lịch. ${dto.reason.trim()}`,
            },
          });
          return tx.shootBooking.findUniqueOrThrow({
            where: { id },
            select: bookingSelect,
          });
        }

        const startAt = request.requestedStartAt;
        const endAt = request.requestedEndAt;
        const local = localTime(startAt);
        const endLocal = localTime(endAt);
        const studio = await tx.studioSettings.findUnique({
          where: { id: 'lumora' },
        });
        const hoursObject = studio?.openingHours;
        const hours =
          hoursObject &&
          typeof hoursObject === 'object' &&
          !Array.isArray(hoursObject)
            ? parseStudioHours(
                (hoursObject as Record<string, unknown>)[
                  WEEKDAYS[local.weekday]
                ],
              )
            : null;
        if (
          startAt <= now ||
          !hours ||
          local.day !== endLocal.day ||
          local.minute < hours.start ||
          endLocal.minute > hours.end
        )
          throw new BadRequestException(
            'Giờ đề xuất nằm ngoài thời gian hoạt động của studio.',
          );
        const bufferMinutes = booking.bookingBufferSnapshotMinutes ?? 0;
        const interval = bufferedInterval(startAt, endAt, bufferMinutes);
        const profiles = await tx.photographerProfile.findMany({
          where: {
            isAvailable: true,
            user: { status: 'ACTIVE' },
            weeklyHours: { some: { weekday: local.weekday } },
          },
          select: {
            id: true,
            maxShootsPerDay: true,
            weeklyHours: {
              where: { weekday: local.weekday },
              select: { startMinute: true, endMinute: true },
            },
          },
          orderBy: { id: 'asc' },
        });
        profiles.sort((a, b) =>
          a.id === booking.photographerId
            ? -1
            : b.id === booking.photographerId
              ? 1
              : a.id.localeCompare(b.id),
        );
        let chosenPhotographerId: string | null = null;
        for (const profile of profiles) {
          if (
            !profile.weeklyHours.some(
              (shift) =>
                shift.startMinute <= local.minute &&
                endLocal.minute <= shift.endMinute,
            )
          )
            continue;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${profile.id}))`;
          const blocked = await tx.photographerTimeBlock.findFirst({
            where: {
              photographerId: profile.id,
              startAt: { lt: endAt },
              endAt: { gt: startAt },
            },
            select: { id: true },
          });
          const shoot = await tx.shootBooking.findFirst({
            where: {
              id: { not: id },
              photographerId: profile.id,
              status: { in: [...BLOCKING_STATUSES] },
              startAt: {
                lt: new Date(endAt.getTime() + bufferMinutes * MINUTE),
              },
              endAt: {
                gt: new Date(startAt.getTime() - bufferMinutes * MINUTE),
              },
            },
            select: { id: true },
          });
          const hold = await tx.resourceHold.findFirst({
            where: {
              bookingId: { not: id },
              resourceKey: `PHOTOGRAPHER:${profile.id}`,
              releasedAt: null,
              expiresAt: { gt: now },
              startAt: { lt: interval.endAt },
              endAt: { gt: interval.startAt },
            },
            select: { id: true },
          });
          if (blocked || shoot || hold) continue;
          if (
            (await shootsOnDay(
              tx,
              profile.id,
              startAt,
              [...BLOCKING_STATUSES],
              id,
            )) >= profile.maxShootsPerDay
          )
            continue;
          chosenPhotographerId = profile.id;
          break;
        }
        if (!chosenPhotographerId)
          throw new ConflictException(
            'SLOT_TAKEN: Khung giờ đề xuất không còn trống.',
          );
        if (request.previousStatus === 'PENDING_DEPOSIT') {
          const hold = await tx.resourceHold.findUnique({
            where: { bookingId: id },
          });
          if (!hold || hold.releasedAt)
            throw new ConflictException('Lượt giữ chỗ không còn hiệu lực.');
          await tx.resourceHold.update({
            where: { bookingId: id },
            data: {
              resourceKey: `PHOTOGRAPHER:${chosenPhotographerId}`,
              startAt: interval.startAt,
              endAt: interval.endAt,
            },
          });
        } else {
          await tx.resourceHold.updateMany({
            where: { bookingId: id, releasedAt: null },
            data: { releasedAt: now },
          });
        }
        await tx.shootBooking.update({
          where: { id },
          data: {
            startAt,
            endAt,
            deliveryDueAt: new Date(
              startAt.getTime() +
                (booking.deliveryDaysSnapshot ?? 7) * 1440 * MINUTE,
            ),
            dueSoonNotifiedAt: null,
            overdueNotifiedAt: null,
            photographerId: chosenPhotographerId,
            status: request.previousStatus,
          },
        });
        await tx.bookingRescheduleRequest.update({
          where: { id: request.id },
          data: {
            status: 'APPROVED',
            decisionReason: dto.reason.trim(),
            decidedById: user.id,
            decidedAt: now,
          },
        });
        await tx.shootStatusHistory.create({
          data: {
            bookingId: id,
            actorId: user.id,
            fromStatus: 'RESCHEDULE_REQUESTED',
            toStatus: request.previousStatus,
            reason: `Đã duyệt đổi lịch ${booking.startAt.toISOString()} → ${startAt.toISOString()}. ${dto.reason.trim()}`,
          },
        });
        return tx.shootBooking.findUniqueOrThrow({
          where: { id },
          select: bookingSelect,
        });
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P2004' || code === '23P01')
        throw new ConflictException(
          'SLOT_TAKEN: Khung giờ đề xuất không còn trống.',
        );
      throw error;
    }
  }
}
