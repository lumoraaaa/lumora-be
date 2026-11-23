import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, PaymentStatus } from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  AdminPaymentQueryDto,
  RecordFinalPaymentDto,
  RecordRefundDto,
  SandboxWebhookDto,
} from './payments.dto.js';
import {
  assertSandboxEnabled,
  sandboxCheckout,
  verifySandboxToken,
} from './sandbox-provider.js';

const paymentInclude = {
  booking: {
    select: {
      id: true,
      code: true,
      customerName: true,
      status: true,
      priceSnapshotVnd: true,
    },
  },
  transactions: { orderBy: { createdAt: 'asc' as const } },
  refunds: { orderBy: { createdAt: 'asc' as const } },
} as const;
const servicePaymentStatuses: PaymentStatus[] = [
  'SUCCEEDED',
  'REFUND_PENDING',
  'REFUNDED',
];

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
  ) {}

  private async remaining(
    tx: Prisma.TransactionClient,
    bookingId: string,
    total: number,
  ) {
    const payments = await tx.payment.findMany({
      where: { bookingId, status: { in: servicePaymentStatuses } },
      select: { receivedVnd: true, refunds: { select: { amountVnd: true } } },
    });
    const paid = payments.reduce(
      (sum, payment) => sum + payment.receivedVnd,
      0,
    );
    const refunded = payments.reduce(
      (sum, payment) =>
        sum +
        payment.refunds.reduce((value, refund) => value + refund.amountVnd, 0),
      0,
    );
    return Math.max(0, total - paid + refunded);
  }

  async createDeposit(user: AuthUser, bookingId: string) {
    assertSandboxEnabled();
    await this.bookings.expireDue();
    const payment = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
      const booking = await tx.shootBooking.findFirst({
        where: { id: bookingId, customerId: user.id },
        include: {
          rescheduleRequests: { where: { status: 'PENDING' }, take: 1 },
        },
      });
      if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
      const pendingReschedule =
        booking.status === 'RESCHEDULE_REQUESTED' &&
        booking.rescheduleRequests[0]?.previousStatus === 'PENDING_DEPOSIT';
      if (booking.status !== 'PENDING_DEPOSIT' && !pendingReschedule)
        throw new BadRequestException('Đơn không còn chờ thanh toán cọc.');
      if (!booking.holdExpiresAt || booking.holdExpiresAt <= new Date())
        throw new BadRequestException('Lượt giữ chỗ đã hết hạn.');
      if (!booking.depositSnapshotVnd || booking.depositSnapshotVnd <= 0)
        throw new BadRequestException('Đơn không có tiền cọc hợp lệ.');
      const existing = await tx.payment.findFirst({
        where: { bookingId, kind: 'DEPOSIT', status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
      });
      if (existing) return existing;
      return tx.payment.create({
        data: {
          bookingId,
          kind: 'DEPOSIT',
          method: 'SANDBOX',
          amountVnd: booking.depositSnapshotVnd,
          checkoutExpiresAt: booking.holdExpiresAt,
        },
      });
    });
    return { ...payment, ...(await sandboxCheckout(payment.id)) };
  }

  async customerList(user: AuthUser, bookingId: string) {
    await this.bookings.expireDue();
    const booking = await this.prisma.shootBooking.findFirst({
      where: { id: bookingId, customerId: user.id },
      select: { id: true, priceSnapshotVnd: true },
    });
    if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
    const payments = await this.prisma.payment.findMany({
      where: { bookingId },
      select: {
        id: true,
        bookingId: true,
        kind: true,
        method: true,
        status: true,
        amountVnd: true,
        receivedVnd: true,
        evidenceReference: true,
        checkoutExpiresAt: true,
        createdAt: true,
        refunds: {
          select: {
            id: true,
            amountVnd: true,
            method: true,
            evidenceReference: true,
            reason: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    const remainingVnd = await this.prisma.$transaction((tx) =>
      this.remaining(tx, bookingId, booking.priceSnapshotVnd ?? 0),
    );
    return { payments, remainingVnd };
  }

  async sandboxDetails(paymentId: string, token: string) {
    verifySandboxToken(paymentId, token);
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        booking: { select: { code: true, packageNameSnapshot: true } },
      },
    });
    if (!payment || payment.method !== 'SANDBOX')
      throw new NotFoundException('Không tìm thấy yêu cầu thanh toán.');
    return {
      id: payment.id,
      bookingId: payment.bookingId,
      amountVnd: payment.amountVnd,
      status: payment.status,
      bookingCode: payment.booking.code,
      packageName: payment.booking.packageNameSnapshot,
      expiresAt: payment.checkoutExpiresAt,
    };
  }

  async sandboxComplete(paymentId: string, token: string) {
    verifySandboxToken(paymentId, token);
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });
    if (!payment || payment.method !== 'SANDBOX')
      throw new NotFoundException('Không tìm thấy yêu cầu thanh toán.');
    if (payment.status !== 'PENDING')
      return { duplicate: true, paymentStatus: payment.status };
    return this.applyProviderEvent({
      eventId: `sandbox-${randomUUID()}`,
      paymentId,
      amountVnd: payment.amountVnd,
      result: 'SUCCEEDED',
    });
  }

  async applyProviderEvent(event: SandboxWebhookDto) {
    const preliminary = await this.prisma.payment.findUnique({
      where: { id: event.paymentId },
      select: { bookingId: true },
    });
    if (!preliminary)
      throw new NotFoundException('Không tìm thấy khoản thanh toán.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${preliminary.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${event.paymentId}::uuid FOR UPDATE`;
      const duplicate = await tx.paymentTransaction.findUnique({
        where: { providerEventId: event.eventId },
      });
      if (duplicate) {
        if (duplicate.paymentId !== event.paymentId)
          throw new ConflictException(
            'Mã sự kiện đã thuộc khoản thanh toán khác.',
          );
        if (duplicate.amountVnd !== event.amountVnd)
          throw new ConflictException(
            'Mã sự kiện bị gửi lại với số tiền khác.',
          );
        const current = await tx.payment.findUniqueOrThrow({
          where: { id: event.paymentId },
        });
        return { duplicate: true, paymentStatus: current.status };
      }
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: event.paymentId },
      });
      if (payment.method !== 'SANDBOX' || payment.kind !== 'DEPOSIT')
        throw new BadRequestException(
          'Loại khoản thanh toán không hỗ trợ callback này.',
        );
      const booking = await tx.shootBooking.findUniqueOrThrow({
        where: { id: payment.bookingId },
        include: {
          rescheduleRequests: { where: { status: 'PENDING' }, take: 1 },
        },
      });
      let outcome: 'SUCCEEDED' | 'FAILED' | 'NEEDS_REVIEW' | 'LATE_PAID' =
        'NEEDS_REVIEW';
      let reason: string | undefined;
      const now = new Date();
      if (
        payment.status !== 'PENDING' &&
        !(payment.status === 'EXPIRED' && event.result === 'SUCCEEDED')
      ) {
        reason = `Khoản thanh toán đã ở trạng thái ${payment.status}.`;
        if (payment.status === 'FAILED' && event.result === 'SUCCEEDED')
          await tx.payment.update({
            where: { id: payment.id },
            data: { status: 'NEEDS_REVIEW', receivedVnd: event.amountVnd },
          });
      } else if (event.amountVnd !== payment.amountVnd) {
        reason = 'Số tiền thông báo không khớp yêu cầu.';
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'NEEDS_REVIEW',
            receivedVnd: event.result === 'SUCCEEDED' ? event.amountVnd : 0,
          },
        });
      } else if (event.result === 'FAILED') {
        outcome = 'FAILED';
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'FAILED' },
        });
      } else if (
        booking.status === 'EXPIRED' ||
        booking.status === 'CANCELLED' ||
        !booking.holdExpiresAt ||
        booking.holdExpiresAt <= now
      ) {
        outcome = 'LATE_PAID';
        reason = 'Tiền đến sau khi đơn hoặc lượt giữ chỗ hết hiệu lực.';
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'LATE_PAID', receivedVnd: event.amountVnd },
        });
        if (
          booking.status === 'PENDING_DEPOSIT' ||
          (booking.status === 'RESCHEDULE_REQUESTED' &&
            booking.rescheduleRequests[0]?.previousStatus === 'PENDING_DEPOSIT')
        ) {
          await tx.shootBooking.update({
            where: { id: booking.id },
            data: { status: 'EXPIRED' },
          });
          await tx.bookingRescheduleRequest.updateMany({
            where: { bookingId: booking.id, status: 'PENDING' },
            data: { status: 'EXPIRED', decisionReason: reason, decidedAt: now },
          });
          await tx.resourceHold.updateMany({
            where: { bookingId: booking.id, releasedAt: null },
            data: { releasedAt: now },
          });
          await tx.shootStatusHistory.create({
            data: {
              bookingId: booking.id,
              fromStatus: booking.status,
              toStatus: 'EXPIRED',
              reason,
            },
          });
        }
      } else if (
        booking.status === 'PENDING_DEPOSIT' ||
        (booking.status === 'RESCHEDULE_REQUESTED' &&
          booking.rescheduleRequests[0]?.previousStatus === 'PENDING_DEPOSIT')
      ) {
        outcome = 'SUCCEEDED';
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'SUCCEEDED', receivedVnd: event.amountVnd },
        });
        await tx.resourceHold.updateMany({
          where: { bookingId: booking.id, releasedAt: null },
          data: { releasedAt: now },
        });
        if (booking.status === 'PENDING_DEPOSIT') {
          await tx.shootBooking.update({
            where: { id: booking.id },
            data: { status: 'DEPOSIT_PAID' },
          });
          await tx.shootStatusHistory.create({
            data: {
              bookingId: booking.id,
              fromStatus: 'PENDING_DEPOSIT',
              toStatus: 'DEPOSIT_PAID',
              reason: 'Đã xác minh tiền cọc.',
            },
          });
        } else {
          await tx.bookingRescheduleRequest.update({
            where: { id: booking.rescheduleRequests[0].id },
            data: { previousStatus: 'DEPOSIT_PAID' },
          });
          await tx.shootStatusHistory.create({
            data: {
              bookingId: booking.id,
              fromStatus: 'RESCHEDULE_REQUESTED',
              toStatus: 'RESCHEDULE_REQUESTED',
              reason: 'Đã xác minh tiền cọc trong khi chờ đổi lịch.',
            },
          });
        }
      } else {
        reason = `Đơn đã ở trạng thái ${booking.status}; cần đối soát.`;
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'NEEDS_REVIEW', receivedVnd: event.amountVnd },
        });
      }
      await tx.paymentTransaction.create({
        data: {
          paymentId: payment.id,
          providerEventId: event.eventId,
          amountVnd: event.amountVnd,
          outcome,
          reason,
        },
      });
      const latest = await tx.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      return { duplicate: false, paymentStatus: latest.status };
    });
  }

  async adminList(query: AdminPaymentQueryDto) {
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status as PaymentStatus } : {}),
      ...(query.q
        ? {
            OR: [
              { booking: { code: { contains: query.q, mode: 'insensitive' } } },
              {
                booking: {
                  customerName: { contains: query.q, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        include: {
          booking: {
            select: { id: true, code: true, customerName: true, status: true },
          },
          refunds: true,
        },
        orderBy: { [query.sort]: query.order },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { rows, total };
  }

  async adminDetail(id: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: paymentInclude,
    });
    if (!payment)
      throw new NotFoundException('Không tìm thấy khoản thanh toán.');
    const remainingVnd = await this.prisma.$transaction((tx) =>
      this.remaining(
        tx,
        payment.bookingId,
        payment.booking.priceSnapshotVnd ?? 0,
      ),
    );
    return { ...payment, remainingVnd };
  }

  async recordFinal(
    user: AuthUser,
    bookingId: string,
    dto: RecordFinalPaymentDto,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
        const booking = await tx.shootBooking.findUnique({
          where: { id: bookingId },
        });
        if (!booking)
          throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
        if (
          ![
            'DEPOSIT_PAID',
            'CONFIRMED',
            'IN_PROGRESS',
            'SHOT',
            'PHOTO_SELECTION',
            'EDITING',
            'DELIVERED',
            'COMPLETED',
          ].includes(booking.status)
        )
          throw new BadRequestException(
            'Đơn chưa thể ghi nhận khoản thanh toán cuối.',
          );
        const remaining = await this.remaining(
          tx,
          bookingId,
          booking.priceSnapshotVnd ?? 0,
        );
        if (dto.amountVnd > remaining || remaining === 0)
          throw new BadRequestException('Số tiền vượt quá khoản còn lại.');
        const evidenceReference = dto.evidenceReference.trim();
        if (evidenceReference.length < 2)
          throw new BadRequestException('Cần mã chứng từ.');
        const payment = await tx.payment.create({
          data: {
            bookingId,
            kind: 'FINAL',
            method: dto.method,
            status: 'SUCCEEDED',
            amountVnd: dto.amountVnd,
            receivedVnd: dto.amountVnd,
            evidenceReference,
            recordedById: user.id,
          },
        });
        await tx.paymentTransaction.create({
          data: {
            paymentId: payment.id,
            providerEventId: `MANUAL:${payment.id}`,
            amountVnd: payment.amountVnd,
            outcome: 'SUCCEEDED',
            reason: `Admin ${user.id} ghi nhận chứng từ ${evidenceReference}.`,
          },
        });
        return payment;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Chứng từ thanh toán đã được ghi nhận.');
      throw error;
    }
  }

  async recordRefund(user: AuthUser, paymentId: string, dto: RecordRefundDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const preliminary = await tx.payment.findUnique({
          where: { id: paymentId },
          select: { bookingId: true },
        });
        if (!preliminary)
          throw new NotFoundException('Không tìm thấy khoản thanh toán.');
        await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${preliminary.bookingId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId}::uuid FOR UPDATE`;
        const payment = await tx.payment.findUniqueOrThrow({
          where: { id: paymentId },
          include: { booking: true, refunds: true },
        });
        if (
          !['CANCELLED', 'EXPIRED'].includes(payment.booking.status) &&
          !['LATE_PAID', 'NEEDS_REVIEW'].includes(payment.status)
        )
          throw new BadRequestException(
            'Chỉ hoàn tiền cho đơn đã hủy/hết hạn hoặc thanh toán đến muộn.',
          );
        if (
          !['SUCCEEDED', 'LATE_PAID', 'NEEDS_REVIEW', 'REFUNDED'].includes(
            payment.status,
          )
        )
          throw new BadRequestException(
            'Khoản này chưa được ghi nhận tiền để hoàn.',
          );
        const received = payment.receivedVnd;
        const refunded = payment.refunds.reduce(
          (sum, refund) => sum + refund.amountVnd,
          0,
        );
        if (!received || dto.amountVnd > received - refunded)
          throw new BadRequestException('Số tiền hoàn vượt quá khoản đã nhận.');
        const evidenceReference = dto.evidenceReference.trim();
        const reason = dto.reason.trim();
        if (evidenceReference.length < 2 || reason.length < 2)
          throw new BadRequestException('Cần chứng từ và lý do hoàn tiền.');
        const refund = await tx.refund.create({
          data: {
            paymentId,
            amountVnd: dto.amountVnd,
            method: dto.method,
            evidenceReference,
            reason,
            recordedById: user.id,
          },
        });
        if (refunded + dto.amountVnd === received)
          await tx.payment.update({
            where: { id: paymentId },
            data: { status: 'REFUNDED' },
          });
        return refund;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Chứng từ hoàn tiền đã được ghi nhận.');
      throw error;
    }
  }
}
