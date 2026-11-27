import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CancellationInitiator,
  PaymentMethod,
  Prisma,
  ShootStatus,
} from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  newRefundCode,
  VIETQR_BANK_CODES,
} from '../payments/sepay-provider.js';
import {
  describeTiers,
  quoteCancellation,
  readTiers,
} from './cancellation-policy.js';
import type { RefundAccountDto } from './bookings.dto.js';
import { bookingSelect } from './bookings.service.js';

const CUSTOMER_CANCELLABLE: ShootStatus[] = [
  'PENDING_DEPOSIT',
  'DEPOSIT_PAID',
  'CONFIRMED',
  'ASSIGNED',
];
const STUDIO_NOT_CANCELLABLE: ShootStatus[] = [
  'CANCELLED',
  'COMPLETED',
  'EXPIRED',
];
/** Payment statuses whose received money belongs to the booking. */
const HELD_PAYMENT_STATUSES = [
  'SUCCEEDED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;

type Tx = Prisma.TransactionClient;

export type RefundAccount = {
  bankCode: string;
  accountNumber: string;
  accountName: string;
};

export function normalizeRefundAccount(
  account: RefundAccountDto | undefined | null,
): RefundAccount | null {
  if (!account) return null;
  const bankCode = account.bankCode.trim();
  const accountNumber = account.accountNumber.replace(/\s+/g, '');
  const accountName = account.accountName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (!VIETQR_BANK_CODES.includes(bankCode))
    throw new BadRequestException('Ngân hàng nhận hoàn tiền không hợp lệ.');
  if (!/^[0-9A-Za-z]{4,30}$/.test(accountNumber))
    throw new BadRequestException('Số tài khoản nhận hoàn tiền không hợp lệ.');
  if (!/^[A-Z ]{2,100}$/.test(accountName))
    throw new BadRequestException('Tên chủ tài khoản không hợp lệ.');
  return { bankCode, accountNumber, accountName };
}

@Injectable()
export class CancellationService {
  constructor(private readonly prisma: PrismaService) {}

  /** Money received per payment that is still with the studio. */
  private async heldFunds(tx: Tx, bookingId: string) {
    const payments = await tx.payment.findMany({
      where: { bookingId, status: { in: [...HELD_PAYMENT_STATUSES] } },
      select: {
        id: true,
        kind: true,
        method: true,
        receivedVnd: true,
        createdAt: true,
        refunds: { select: { amountVnd: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const rows = payments.map((payment) => ({
      id: payment.id,
      kind: payment.kind,
      method: payment.method,
      availableVnd:
        payment.receivedVnd -
        payment.refunds.reduce((sum, refund) => sum + refund.amountVnd, 0),
    }));
    return {
      rows,
      totalVnd: rows.reduce(
        (sum, row) => sum + Math.max(0, row.availableVnd),
        0,
      ),
    };
  }

  private assertCancellable(
    booking: { status: ShootStatus; startAt: Date },
    previousStatus: ShootStatus | undefined,
    initiator: CancellationInitiator,
    now: Date,
  ) {
    const effective =
      booking.status === 'RESCHEDULE_REQUESTED'
        ? previousStatus
        : booking.status;
    if (initiator === 'STUDIO') {
      if (STUDIO_NOT_CANCELLABLE.includes(booking.status))
        throw new BadRequestException(
          'Đơn này không thể hủy ở trạng thái hiện tại.',
        );
      return;
    }
    if (!effective || !CUSTOMER_CANCELLABLE.includes(effective))
      throw new BadRequestException(
        'Đơn này không thể hủy ở trạng thái hiện tại.',
      );
    if (effective !== 'PENDING_DEPOSIT' && booking.startAt <= now)
      throw new BadRequestException(
        'Buổi chụp đã bắt đầu; vui lòng liên hệ studio.',
      );
  }

  private async loadForCancel(tx: Tx, bookingId: string, customerId?: string) {
    const booking = await tx.shootBooking.findFirst({
      where: { id: bookingId, ...(customerId ? { customerId } : {}) },
      include: {
        rescheduleRequests: { where: { status: 'PENDING' }, take: 1 },
      },
    });
    if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
    return booking;
  }

  private async computeQuote(
    tx: Tx,
    booking: Awaited<ReturnType<CancellationService['loadForCancel']>>,
    initiator: CancellationInitiator,
    now: Date,
  ) {
    const studio = booking.cancellationTiersSnapshot
      ? null
      : await tx.studioSettings.findUnique({
          where: { id: 'lumora' },
          select: { cancellationTiers: true },
        });
    const tiers = readTiers(
      booking.cancellationTiersSnapshot,
      studio?.cancellationTiers,
    );
    const funds = await this.heldFunds(tx, booking.id);
    const quote = quoteCancellation({
      initiator,
      startAt: booking.startAt,
      now,
      depositVnd: booking.depositSnapshotVnd ?? 0,
      paidVnd: funds.totalVnd,
      tiers,
    });
    return { quote, tiers, funds };
  }

  async quote(
    bookingId: string,
    initiator: CancellationInitiator,
    customerId?: string,
  ) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const booking = await this.loadForCancel(tx, bookingId, customerId);
      let allowed = true;
      let blockedReason: string | null = null;
      try {
        this.assertCancellable(
          booking,
          booking.rescheduleRequests[0]?.previousStatus,
          initiator,
          now,
        );
      } catch (error) {
        allowed = false;
        blockedReason = (error as Error).message;
      }
      const { quote, tiers } = await this.computeQuote(
        tx,
        booking,
        initiator,
        now,
      );
      return {
        ...quote,
        allowed,
        blockedReason,
        requiresRefundAccount: quote.refundVnd > 0,
        tiers,
        policyLines: booking.depositSnapshotVnd ? describeTiers(tiers) : [],
        quotedAt: now,
      };
    });
  }

  async cancel(input: {
    bookingId: string;
    actor: AuthUser;
    initiator: CancellationInitiator;
    reason: string;
    refundAccount?: RefundAccountDto | null;
    customerId?: string;
  }) {
    const reason = input.reason.trim();
    if (reason.length < 2)
      throw new BadRequestException('Vui lòng nhập lý do hủy.');
    const account = normalizeRefundAccount(input.refundAccount);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${input.bookingId}::uuid FOR UPDATE`;
      const booking = await this.loadForCancel(
        tx,
        input.bookingId,
        input.customerId,
      );
      const request = booking.rescheduleRequests[0];
      this.assertCancellable(
        booking,
        request?.previousStatus,
        input.initiator,
        now,
      );
      // Lock the booking's payments so a concurrent webhook cannot change them.
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE "bookingId" = ${booking.id}::uuid FOR UPDATE`;
      const { quote, funds } = await this.computeQuote(
        tx,
        booking,
        input.initiator,
        now,
      );
      if (quote.refundVnd > 0 && !account && input.initiator === 'CUSTOMER')
        throw new BadRequestException(
          'Vui lòng nhập tài khoản ngân hàng để nhận hoàn tiền.',
        );
      const changed = await tx.shootBooking.updateMany({
        where: { id: booking.id, status: booking.status },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelledBy: input.initiator,
          cancellationReason: reason,
          cancellationRefundPercent: quote.refundPercent,
          cancellationFeeVnd: quote.feeVnd,
          cancellationRefundVnd: quote.refundVnd,
        },
      });
      if (!changed.count)
        throw new ConflictException('Trạng thái đơn vừa thay đổi.');
      if (request)
        await tx.bookingRescheduleRequest.update({
          where: { id: request.id },
          data: {
            status: 'CANCELLED',
            decisionReason:
              input.initiator === 'CUSTOMER'
                ? `Khách hủy đơn: ${reason}`
                : `Studio hủy đơn: ${reason}`,
            decidedAt: now,
            ...(input.actor.role === 'ADMIN'
              ? { decidedById: input.actor.id }
              : {}),
          },
        });
      await tx.payment.updateMany({
        where: { bookingId: booking.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      await tx.resourceHold.updateMany({
        where: { bookingId: booking.id, releasedAt: null },
        data: { releasedAt: now },
      });

      // Refund FINAL payments first so the fee is only kept from the deposit.
      let remaining = quote.refundVnd;
      const ordered = [...funds.rows].sort((a, b) =>
        a.kind === b.kind ? 0 : a.kind === 'FINAL' ? -1 : 1,
      );
      for (const row of ordered) {
        if (remaining <= 0) break;
        const amountVnd = Math.min(row.availableVnd, remaining);
        if (amountVnd <= 0) continue;
        remaining -= amountVnd;
        const method: PaymentMethod =
          row.method === 'SEPAY' || row.method === 'SANDBOX'
            ? row.method
            : 'BANK_TRANSFER';
        await tx.refund.create({
          data: {
            paymentId: row.id,
            status: 'PENDING',
            amountVnd,
            method,
            reason: `Hoàn tiền hủy đơn ${booking.code ?? booking.id} (${quote.refundPercent}% cọc): ${reason}`,
            transferCode: newRefundCode(),
            recipientBankCode: account?.bankCode,
            recipientAccountNumber: account?.accountNumber,
            recipientAccountName: account?.accountName,
            recordedById: input.actor.id,
          },
        });
        await tx.payment.update({
          where: { id: row.id },
          data: { status: 'REFUND_PENDING' },
        });
      }

      const money =
        quote.paidVnd > 0
          ? ` Đã nhận ${quote.paidVnd}đ; phí hủy ${quote.feeVnd}đ; hoàn ${quote.refundVnd}đ.`
          : '';
      await tx.shootStatusHistory.create({
        data: {
          bookingId: booking.id,
          actorId: input.actor.id,
          fromStatus: booking.status,
          toStatus: 'CANCELLED',
          reason: `${input.initiator === 'CUSTOMER' ? 'Khách hủy' : 'Studio hủy'}: ${reason}.${money}`,
        },
      });
      return tx.shootBooking.findUniqueOrThrow({
        where: { id: booking.id },
        select: bookingSelect,
      });
    });
  }

  /** Customer adds or corrects the account for refunds still waiting to be paid. */
  async updateRefundAccount(
    user: AuthUser,
    bookingId: string,
    dto: RefundAccountDto,
  ) {
    const account = normalizeRefundAccount(dto)!;
    const booking = await this.prisma.shootBooking.findFirst({
      where: { id: bookingId, customerId: user.id },
      select: { id: true },
    });
    if (!booking) throw new NotFoundException('Không tìm thấy đơn đặt lịch.');
    const updated = await this.prisma.refund.updateMany({
      where: { status: 'PENDING', payment: { bookingId } },
      data: {
        recipientBankCode: account.bankCode,
        recipientAccountNumber: account.accountNumber,
        recipientAccountName: account.accountName,
      },
    });
    if (!updated.count)
      throw new BadRequestException('Đơn không có khoản hoàn tiền đang chờ.');
    return { updated: updated.count };
  }
}
