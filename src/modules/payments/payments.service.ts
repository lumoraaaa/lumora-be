import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../config/app.config.js';
import { paymentConfig } from '../../config/payment.config.js';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  BankTransactionOutcome,
  PaymentMethod,
  Prisma,
  PaymentStatus,
} from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { normalizeRefundAccount } from '../bookings/cancellation.service.js';
import type {
  AdminBankTransactionQueryDto,
  AdminRefundQueryDto,
  CompleteRefundDto,
  CreateRefundRequestDto,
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
import {
  extractPaymentCode,
  extractRefundCode,
  newPaymentCode,
  newRefundCode,
  refundTransferInstructions,
  sepayPayloadSchema,
  sepayTransferInstructions,
} from './sepay-provider.js';

const MAX_INT_VND = 2_000_000_000;
const refundPublicSelect = {
  id: true,
  status: true,
  amountVnd: true,
  method: true,
  evidenceReference: true,
  reason: true,
  transferCode: true,
  recipientBankCode: true,
  recipientAccountNumber: true,
  recipientAccountName: true,
  completedAt: true,
  createdAt: true,
} as const;

export type ProviderEvent = SandboxWebhookDto;

const paymentInclude = {
  booking: {
    select: {
      id: true,
      code: true,
      customerName: true,
      status: true,
      priceSnapshotVnd: true,
      depositSnapshotVnd: true,
    },
  },
  transactions: { orderBy: { createdAt: 'asc' as const } },
  refunds: { orderBy: { createdAt: 'asc' as const } },
  bankTransactions: {
    orderBy: { createdAt: 'asc' as const },
    omit: { payload: true },
  },
} as const;
const servicePaymentStatuses: PaymentStatus[] = [
  'SUCCEEDED',
  'REFUND_PENDING',
  'REFUNDED',
];

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  constructor(
    @Inject(appConfig.KEY) private readonly app: ConfigType<typeof appConfig>,
    @Inject(paymentConfig.KEY)
    private readonly payment: ConfigType<typeof paymentConfig>,
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
  ) {}

  private async remaining(
    tx: Prisma.TransactionClient,
    bookingId: string,
    total: number,
  ) {
    const booking = await tx.shootBooking.findUnique({
      where: { id: bookingId },
      select: { status: true },
    });
    if (!booking || ['CANCELLED', 'EXPIRED'].includes(booking.status)) return 0;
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

  private checkoutView<
    T extends {
      id: string;
      method: PaymentMethod;
      amountVnd: number;
      providerReference: string | null;
    },
  >(payment: T) {
    if (payment.method === 'SEPAY')
      return {
        ...payment,
        provider: 'SEPAY' as const,
        transfer: sepayTransferInstructions(payment),
      };
    return { ...payment, provider: 'SANDBOX' as const };
  }

  private async accessibleBooking(user: AuthUser, bookingId: string) {
    const booking = await this.prisma.shootBooking.findUnique({
      where: { id: bookingId },
      include: { photographer: { select: { userId: true } } },
    });
    if (
      !booking ||
      (user.role !== 'ADMIN' && booking.photographer.userId !== user.id)
    )
      throw new NotFoundException('Không tìm thấy buổi chụp.');
    return booking;
  }

  async bookingQr(user: AuthUser, bookingId: string) {
    const booking = await this.accessibleBooking(user, bookingId);
    const remainingVnd = await this.prisma.$transaction((tx) =>
      this.remaining(tx, bookingId, booking.priceSnapshotVnd ?? 0),
    );
    const payment = await this.prisma.payment.findFirst({
      where: { bookingId, kind: 'FINAL', method: { in: ['SEPAY', 'SANDBOX'] } },
      orderBy: { createdAt: 'desc' },
    });
    return {
      provider: this.payment.PAYMENT_PROVIDER === 'sepay' ? 'SEPAY' : 'SANDBOX',
      remainingVnd,
      payment: payment
        ? {
            ...this.checkoutView(payment),
            ...(payment.status === 'PENDING' &&
            payment.method === 'SANDBOX' &&
            this.app.NODE_ENV !== 'production'
              ? await sandboxCheckout(payment.id)
              : {}),
          }
        : null,
    };
  }

  async openBookingQr(user: AuthUser, bookingId: string) {
    const method: PaymentMethod =
      this.payment.PAYMENT_PROVIDER === 'sepay' ? 'SEPAY' : 'SANDBOX';
    if (method === 'SANDBOX') assertSandboxEnabled();
    await this.accessibleBooking(user, bookingId);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
      const booking = await tx.shootBooking.findUniqueOrThrow({
        where: { id: bookingId },
        include: { createdBy: { select: { role: true } } },
      });
      if (
        booking.status !== 'SHOT' &&
        !(
          user.role === 'ADMIN' &&
          booking.status === 'CONFIRMED' &&
          booking.createdBy.role === 'ADMIN'
        )
      )
        throw new BadRequestException(
          'Chỉ mở QR tại quầy khi xác nhận lịch hoặc sau khi chụp xong.',
        );
      if (!booking.priceSnapshotVnd || booking.priceSnapshotVnd <= 0)
        throw new BadRequestException('Buổi chụp chưa có giá thanh toán.');
      const amountVnd = await this.remaining(
        tx,
        bookingId,
        booking.priceSnapshotVnd,
      );
      if (!amountVnd) return;
      const pending = await tx.payment.findFirst({
        where: {
          bookingId,
          kind: 'FINAL',
          status: { in: ['PENDING', 'NEEDS_REVIEW', 'LATE_PAID'] },
        },
      });
      if (pending) {
        if (pending.status !== 'PENDING')
          throw new ConflictException(
            'Khoản chuyển khoản đang cần đối soát; chưa thể tạo QR mới.',
          );
        return;
      }
      await tx.payment.create({
        data: {
          bookingId,
          kind: 'FINAL',
          method,
          amountVnd,
          providerReference: method === 'SEPAY' ? newPaymentCode() : null,
          recordedById: user.id,
        },
      });
    });
    return this.bookingQr(user, bookingId);
  }

  async createDeposit(user: AuthUser, bookingId: string) {
    const method: PaymentMethod =
      this.payment.PAYMENT_PROVIDER === 'sepay' ? 'SEPAY' : 'SANDBOX';
    if (method === 'SANDBOX') assertSandboxEnabled();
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
        where: { bookingId, kind: 'DEPOSIT', status: 'PENDING', method },
        orderBy: { createdAt: 'desc' },
      });
      if (existing) return existing;
      return tx.payment.create({
        data: {
          bookingId,
          kind: 'DEPOSIT',
          method,
          amountVnd: booking.depositSnapshotVnd,
          checkoutExpiresAt: booking.holdExpiresAt,
          providerReference: method === 'SEPAY' ? newPaymentCode() : null,
        },
      });
    });
    if (payment.method === 'SANDBOX')
      return {
        ...this.checkoutView(payment),
        ...(await sandboxCheckout(payment.id)),
      };
    return this.checkoutView(payment);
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
        providerReference: true,
        checkoutExpiresAt: true,
        createdAt: true,
        refunds: {
          select: refundPublicSelect,
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    const remainingVnd = await this.prisma.$transaction((tx) =>
      this.remaining(tx, bookingId, booking.priceSnapshotVnd ?? 0),
    );
    return {
      provider: this.payment.PAYMENT_PROVIDER === 'sepay' ? 'SEPAY' : 'SANDBOX',
      payments: await Promise.all(
        payments.map(async (payment) =>
          payment.status === 'PENDING' && payment.method === 'SEPAY'
            ? this.checkoutView(payment)
            : payment.status === 'PENDING' &&
                payment.method === 'SANDBOX' &&
                this.app.NODE_ENV !== 'production'
              ? {
                  ...this.checkoutView(payment),
                  ...(await sandboxCheckout(payment.id)),
                }
              : payment,
        ),
      ),
      remainingVnd,
    };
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
      kind: payment.kind,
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
    return this.applyProviderEvent(
      {
        eventId: `sandbox-${randomUUID()}`,
        paymentId,
        amountVnd: payment.amountVnd,
        result: 'SUCCEEDED',
      },
      'SANDBOX',
    );
  }

  async applyProviderEvent(event: ProviderEvent, method: PaymentMethod) {
    const result = await this.prisma.$transaction((tx) =>
      this.applyProviderEventTx(tx, event, method),
    );
    return { duplicate: result.duplicate, paymentStatus: result.paymentStatus };
  }

  /**
   * Applies one verified provider event inside the caller's transaction.
   * Locks booking then payment (same order as every other writer).
   */
  private async applyProviderEventTx(
    tx: Prisma.TransactionClient,
    event: ProviderEvent,
    method: PaymentMethod,
  ) {
    {
      const preliminary = await tx.payment.findUnique({
        where: { id: event.paymentId },
        select: { bookingId: true },
      });
      if (!preliminary)
        throw new NotFoundException('Không tìm thấy khoản thanh toán.');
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
        return {
          duplicate: true,
          paymentStatus: current.status,
          outcome: duplicate.outcome,
          reason: duplicate.reason,
        };
      }
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: event.paymentId },
      });
      if (
        payment.method !== method ||
        !['DEPOSIT', 'FINAL'].includes(payment.kind)
      )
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
        (payment.kind === 'DEPOSIT' &&
          (!booking.holdExpiresAt || booking.holdExpiresAt <= now))
      ) {
        outcome = 'LATE_PAID';
        reason = 'Tiền đến sau khi đơn hoặc lượt giữ chỗ hết hiệu lực.';
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'LATE_PAID', receivedVnd: event.amountVnd },
        });
        if (
          payment.kind === 'DEPOSIT' &&
          (booking.status === 'PENDING_DEPOSIT' ||
            (booking.status === 'RESCHEDULE_REQUESTED' &&
              booking.rescheduleRequests[0]?.previousStatus ===
                'PENDING_DEPOSIT'))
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
        payment.kind === 'FINAL' &&
        [
          'CONFIRMED',
          'SHOT',
          'PHOTO_SELECTION',
          'EDITING',
          'DELIVERED',
          'COMPLETED',
        ].includes(booking.status)
      ) {
        outcome = 'SUCCEEDED';
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'SUCCEEDED', receivedVnd: event.amountVnd },
        });
      } else if (
        payment.kind === 'DEPOSIT' &&
        (booking.status === 'PENDING_DEPOSIT' ||
          (booking.status === 'RESCHEDULE_REQUESTED' &&
            booking.rescheduleRequests[0]?.previousStatus ===
              'PENDING_DEPOSIT'))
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
      return {
        duplicate: false,
        paymentStatus: latest.status,
        outcome,
        reason,
      };
    }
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
    return {
      ...payment,
      refunds: payment.refunds.map((refund) => ({
        ...refund,
        transfer:
          refund.status === 'PENDING'
            ? refundTransferInstructions(refund)
            : null,
      })),
      bankTransactions: payment.bankTransactions.map((row) => ({
        ...row,
        amountVnd: Number(row.amountVnd),
      })),
      remainingVnd,
    };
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
        if (booking.depositSnapshotVnd === 0)
          throw new BadRequestException(
            'Đơn này chỉ nhận thanh toán toàn bộ qua mã QR sau buổi chụp.',
          );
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
          ![
            'SUCCEEDED',
            'LATE_PAID',
            'NEEDS_REVIEW',
            'REFUND_PENDING',
            'REFUNDED',
          ].includes(payment.status)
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
            status: 'COMPLETED',
            amountVnd: dto.amountVnd,
            method: dto.method,
            evidenceReference,
            reason,
            recordedById: user.id,
            completedAt: new Date(),
          },
        });
        await this.settleRefundStatus(tx, paymentId);
        return refund;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Chứng từ hoàn tiền đã được ghi nhận.');
      throw error;
    }
  }

  /** Keeps Payment.status consistent with its refunds. */
  private async settleRefundStatus(
    tx: Prisma.TransactionClient,
    paymentId: string,
  ) {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { refunds: { select: { status: true, amountVnd: true } } },
    });
    const completed = payment.refunds
      .filter((refund) => refund.status === 'COMPLETED')
      .reduce((sum, refund) => sum + refund.amountVnd, 0);
    const pending = payment.refunds.some(
      (refund) => refund.status === 'PENDING',
    );
    let status: PaymentStatus = payment.status;
    if (payment.receivedVnd > 0 && completed >= payment.receivedVnd)
      status = 'REFUNDED';
    else if (pending && ['SUCCEEDED', 'REFUNDED'].includes(payment.status))
      status = 'REFUND_PENDING';
    else if (!pending && payment.status === 'REFUND_PENDING')
      status = 'SUCCEEDED';
    if (status !== payment.status)
      await tx.payment.update({ where: { id: paymentId }, data: { status } });
    return status;
  }

  private async lockRefund(tx: Prisma.TransactionClient, refundId: string) {
    const preliminary = await tx.refund.findUnique({
      where: { id: refundId },
      select: { paymentId: true, payment: { select: { bookingId: true } } },
    });
    if (!preliminary)
      throw new NotFoundException('Không tìm thấy khoản hoàn tiền.');
    await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${preliminary.payment.bookingId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${preliminary.paymentId}::uuid FOR UPDATE`;
    return tx.refund.findUniqueOrThrow({ where: { id: refundId } });
  }

  private async completeRefundTx(
    tx: Prisma.TransactionClient,
    refundId: string,
    data: {
      method: PaymentMethod;
      evidenceReference: string;
      completedById?: string;
    },
  ) {
    const refund = await this.lockRefund(tx, refundId);
    if (refund.status !== 'PENDING')
      throw new BadRequestException('Khoản hoàn tiền đã được hoàn tất.');
    const updated = await tx.refund.update({
      where: { id: refundId },
      data: {
        status: 'COMPLETED',
        method: data.method,
        evidenceReference: data.evidenceReference,
        completedAt: new Date(),
        ...(data.completedById && !refund.recordedById
          ? { recordedById: data.completedById }
          : {}),
      },
    });
    await this.settleRefundStatus(tx, refund.paymentId);
    return updated;
  }

  /** Admin confirms a refund paid outside SePay (e.g. another bank account). */
  async completeRefund(
    user: AuthUser,
    refundId: string,
    dto: CompleteRefundDto,
  ) {
    const evidenceReference = dto.evidenceReference.trim();
    if (evidenceReference.length < 2)
      throw new BadRequestException('Cần mã chứng từ chuyển khoản.');
    try {
      return await this.prisma.$transaction((tx) =>
        this.completeRefundTx(tx, refundId, {
          method: dto.method,
          evidenceReference,
          completedById: user.id,
        }),
      );
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Chứng từ hoàn tiền đã được ghi nhận.');
      throw error;
    }
  }

  /**
   * Admin opens a refund that will be paid by bank transfer and confirmed
   * automatically by SePay (money-out webhook with the refund code).
   */
  async createRefundRequest(
    user: AuthUser,
    paymentId: string,
    dto: CreateRefundRequestDto,
  ) {
    const account = normalizeRefundAccount(dto.refundAccount);
    const reason = dto.reason.trim();
    if (reason.length < 2)
      throw new BadRequestException('Cần lý do hoàn tiền.');
    return this.prisma.$transaction(async (tx) => {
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
      const refunded = payment.refunds.reduce(
        (sum, refund) => sum + refund.amountVnd,
        0,
      );
      if (
        !payment.receivedVnd ||
        dto.amountVnd > payment.receivedVnd - refunded
      )
        throw new BadRequestException('Số tiền hoàn vượt quá khoản đã nhận.');
      const refund = await tx.refund.create({
        data: {
          paymentId,
          status: 'PENDING',
          amountVnd: dto.amountVnd,
          method: payment.method === 'SANDBOX' ? 'SANDBOX' : 'SEPAY',
          reason,
          transferCode: newRefundCode(),
          recipientBankCode: account?.bankCode,
          recipientAccountNumber: account?.accountNumber,
          recipientAccountName: account?.accountName,
          recordedById: user.id,
        },
      });
      await this.settleRefundStatus(tx, paymentId);
      return { ...refund, transfer: refundTransferInstructions(refund) };
    });
  }

  async adminRefunds(query: AdminRefundQueryDto) {
    const where: Prisma.RefundWhereInput = query.status
      ? { status: query.status }
      : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.refund.findMany({
        where,
        include: {
          payment: {
            select: {
              id: true,
              kind: true,
              booking: {
                select: { id: true, code: true, customerName: true },
              },
            },
          },
        },
        orderBy: { createdAt: query.status === 'PENDING' ? 'asc' : 'desc' },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.refund.count({ where }),
    ]);
    return {
      rows: rows.map((refund) => ({
        ...refund,
        transfer:
          refund.status === 'PENDING'
            ? refundTransferInstructions(refund)
            : null,
      })),
      total,
    };
  }

  async adminBankTransactions(query: AdminBankTransactionQueryDto) {
    const where: Prisma.BankTransactionWhereInput = query.outcome
      ? { outcome: query.outcome }
      : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.bankTransaction.findMany({
        where,
        omit: { payload: true },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.bankTransaction.count({ where }),
    ]);
    return {
      rows: rows.map((row) => ({ ...row, amountVnd: Number(row.amountVnd) })),
      total,
    };
  }

  /**
   * SePay webhook: money in matches a deposit by its payment code, money out
   * matches a pending refund by its refund code. Every delivery is logged once
   * in BankTransaction; repeated deliveries are acknowledged without effect.
   */
  async handleSepayWebhook(body: unknown) {
    const parsed = sepayPayloadSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Dữ liệu webhook SePay không hợp lệ.');
    const data = parsed.data;
    const providerTxnId = String(data.id);
    const known = await this.prisma.bankTransaction.findUnique({
      where: { provider_providerTxnId: { provider: 'SEPAY', providerTxnId } },
      select: { outcome: true },
    });
    if (known)
      return { success: true, duplicate: true, outcome: known.outcome };
    try {
      return await this.prisma.$transaction(async (tx) => {
        let outcome: BankTransactionOutcome = 'UNMATCHED';
        let note: string | null = null;
        let paymentId: string | null = null;
        let refundId: string | null = null;
        if (
          this.payment.PAYMENT_SEPAY_ACCOUNT_NUMBER &&
          data.accountNumber &&
          data.accountNumber !== this.payment.PAYMENT_SEPAY_ACCOUNT_NUMBER
        ) {
          outcome = 'IGNORED';
          note = 'Giao dịch thuộc tài khoản khác tài khoản nhận cọc.';
        } else if (data.transferType === 'in') {
          const code = extractPaymentCode(data.code, data.content);
          const payment = code
            ? await tx.payment.findUnique({
                where: { providerReference: code },
                select: { id: true, method: true },
              })
            : null;
          if (!code) note = 'Không tìm thấy mã thanh toán trong nội dung.';
          else if (!payment) note = `Mã ${code} không thuộc khoản nào.`;
          else if (payment.method !== 'SEPAY') {
            outcome = 'NEEDS_REVIEW';
            paymentId = payment.id;
            note = 'Mã thuộc khoản không dùng SePay.';
          } else if (data.transferAmount > MAX_INT_VND) {
            outcome = 'NEEDS_REVIEW';
            paymentId = payment.id;
            note = 'Số tiền vượt giới hạn xử lý tự động.';
          } else {
            paymentId = payment.id;
            const result = await this.applyProviderEventTx(
              tx,
              {
                eventId: `SEPAY:${providerTxnId}`,
                paymentId: payment.id,
                amountVnd: data.transferAmount,
                result: 'SUCCEEDED',
              },
              'SEPAY',
            );
            outcome =
              result.outcome === 'SUCCEEDED'
                ? 'MATCHED_PAYMENT'
                : 'NEEDS_REVIEW';
            note =
              result.outcome === 'LATE_PAID'
                ? (result.reason ?? 'Tiền đến muộn.')
                : (result.reason ?? null);
          }
        } else {
          const code = extractRefundCode(data.code, data.content);
          const refund = code
            ? await tx.refund.findUnique({
                where: { transferCode: code },
                select: { id: true },
              })
            : null;
          if (!code) {
            outcome = 'IGNORED';
            note = 'Tiền ra không mang mã hoàn tiền.';
          } else if (!refund) note = `Mã hoàn ${code} không tồn tại.`;
          else {
            refundId = refund.id;
            const current = await this.lockRefund(tx, refund.id);
            paymentId = current.paymentId;
            if (current.status !== 'PENDING') {
              outcome = 'NEEDS_REVIEW';
              note = 'Khoản hoàn đã hoàn tất trước đó; có thể chuyển trùng.';
            } else if (data.transferAmount !== current.amountVnd) {
              outcome = 'NEEDS_REVIEW';
              note = `Số tiền chuyển ${data.transferAmount} khác khoản hoàn ${current.amountVnd}.`;
            } else {
              await this.completeRefundTx(tx, refund.id, {
                method: 'SEPAY',
                evidenceReference: `SEPAY:${providerTxnId}${data.referenceCode ? `/${data.referenceCode}` : ''}`,
              });
              outcome = 'MATCHED_REFUND';
            }
          }
        }
        await tx.bankTransaction.create({
          data: {
            provider: 'SEPAY',
            providerTxnId,
            gateway: data.gateway,
            accountNumber: data.accountNumber,
            subAccount: data.subAccount,
            transactionDate: data.transactionDate,
            transferType: data.transferType,
            amountVnd: BigInt(data.transferAmount),
            code: data.code,
            content: data.content,
            referenceCode: data.referenceCode,
            payload: body as Prisma.InputJsonValue,
            outcome,
            note,
            paymentId,
            refundId,
          },
        });
        if (outcome === 'NEEDS_REVIEW' || outcome === 'UNMATCHED')
          this.logger.warn(
            `SePay transaction ${providerTxnId} ${outcome}: ${note ?? ''}`,
          );
        return { success: true, duplicate: false, outcome };
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        const again = await this.prisma.bankTransaction.findUnique({
          where: {
            provider_providerTxnId: { provider: 'SEPAY', providerTxnId },
          },
          select: { outcome: true },
        });
        if (again)
          return { success: true, duplicate: true, outcome: again.outcome };
      }
      throw error;
    }
  }
}
