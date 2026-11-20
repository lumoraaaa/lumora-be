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
import { PrismaService } from '../database/prisma.service.js';
import {
  bufferedInterval,
  parseStudioHours,
} from '../availability/availability.service.js';
import type {
  CreateBookingDto,
  CustomerBookingQueryDto,
} from './bookings.dto.js';

const MINUTE = 60_000;
const HOLD_MINUTES = 15;
const BLOCKING_STATUSES = [
  'ASSIGNED',
  'CONFIRMED',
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
const bookingSelect = {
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
  cancellationPolicySnapshot: true,
  customerName: true,
  customerEmail: true,
  location: true,
  note: true,
  startAt: true,
  endAt: true,
  holdExpiresAt: true,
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
        where: { status: 'PENDING_DEPOSIT', holdExpiresAt: { lte: now } },
        select: { id: true },
        orderBy: { holdExpiresAt: 'asc' },
        take: 100,
      });
      if (!due.length) return;
      for (const item of due) {
        await this.prisma.$transaction(async (tx) => {
          const changed = await tx.shootBooking.updateMany({
            where: {
              id: item.id,
              status: 'PENDING_DEPOSIT',
              holdExpiresAt: { lte: now },
            },
            data: { status: 'EXPIRED' },
          });
          if (!changed.count) return;
          await tx.resourceHold.updateMany({
            where: { bookingId: item.id, releasedAt: null },
            data: { releasedAt: now },
          });
          await tx.shootStatusHistory.create({
            data: {
              bookingId: item.id,
              fromStatus: 'PENDING_DEPOSIT',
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
              deliveredPhotoSnapshotCount: servicePackage.deliveredPhotoCount,
              editedPhotoSnapshotCount: servicePackage.editedPhotoCount,
              depositPercentSnapshot: servicePackage.depositPercent,
              bookingBufferSnapshotMinutes: bufferMinutes,
              depositPolicySnapshot: studio?.depositPolicy,
              reschedulePolicySnapshot: studio?.reschedulePolicy,
              cancellationPolicySnapshot: studio?.cancellationPolicy,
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
    const where = { customerId: user.id };
    const [rows, total] = await Promise.all([
      this.prisma.shootBooking.findMany({
        where,
        select: bookingSelect,
        orderBy: { createdAt: 'desc' },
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

  async cancel(user: AuthUser, id: string, reason: string) {
    await this.expireDue();
    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.shootBooking.findFirst({
        where: { id, customerId: user.id },
      });
      if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
      if (booking.status !== 'PENDING_DEPOSIT')
        throw new BadRequestException(
          'Đơn này không thể hủy ở trạng thái hiện tại.',
        );
      const changed = await tx.shootBooking.updateMany({
        where: { id, customerId: user.id, status: 'PENDING_DEPOSIT' },
        data: { status: 'CANCELLED' },
      });
      if (!changed.count)
        throw new ConflictException('Trạng thái đơn vừa thay đổi.');
      await tx.resourceHold.updateMany({
        where: { bookingId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });
      await tx.shootStatusHistory.create({
        data: {
          bookingId: id,
          actorId: user.id,
          fromStatus: 'PENDING_DEPOSIT',
          toStatus: 'CANCELLED',
          reason: reason.trim(),
        },
      });
      return tx.shootBooking.findUniqueOrThrow({
        where: { id },
        select: bookingSelect,
      });
    });
  }
}
