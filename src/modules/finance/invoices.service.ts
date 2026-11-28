import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Invoice } from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CASH_EVENTS } from '../dashboard/dashboard.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { EligibleInvoiceQueryDto, InvoiceQueryDto } from './finance.dto.js';

function numberOf(invoice: Pick<Invoice, 'sequence' | 'issuedAt'>) {
  const year = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric',
  }).format(invoice.issuedAt);
  return `HD-${year}-${String(invoice.sequence).padStart(6, '0')}`;
}

const listInclude = {
  booking: { select: { id: true, code: true, status: true } },
} as const;

@Injectable()
export class InvoicesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: InvoiceQueryDto) {
    const q = query.q?.trim();
    const sequenceText = q?.match(/(?:HD-\d{4}-)?(\d+)$/i)?.[1];
    const sequence = sequenceText && Number(sequenceText) <= 2_147_483_647
      ? Number(sequenceText) : null;
    const where: Prisma.InvoiceWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(q ? {
        OR: [
          { customerName: { contains: q, mode: 'insensitive' } },
          { booking: { code: { contains: q, mode: 'insensitive' } } },
          ...(sequence ? [{ sequence }] : []),
        ],
      } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.invoice.findMany({
        where, include: listInclude,
        orderBy: [{ [query.sort]: query.order }, { sequence: 'desc' }],
        skip: (query.page - 1) * query.perPage, take: query.perPage,
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { rows: rows.map((row) => ({ ...row, number: numberOf(row) })), total };
  }

  async eligible(query: EligibleInvoiceQueryDto) {
    const q = query.q?.trim();
    const like = q ? `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%` : null;
    const search = like
      ? Prisma.sql`AND (b.code ILIKE ${like} OR b."customerName" ILIKE ${like})`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{
      id: string; code: string | null; customerName: string;
      packageName: string | null; priceVnd: number; paidVnd: bigint;
    }[]>`
      ${CASH_EVENTS}
      , paid AS (
        SELECT booking_id, SUM(amount_vnd)::bigint AS net
        FROM cash_events GROUP BY booking_id
      )
      SELECT b.id, b.code, b."customerName", b."packageNameSnapshot" AS "packageName",
        b."priceSnapshotVnd" AS "priceVnd", paid.net AS "paidVnd"
      FROM "ShootBooking" b
      JOIN paid ON paid.booking_id = b.id
      LEFT JOIN "Invoice" i ON i."bookingId" = b.id
      WHERE i.id IS NULL AND b.status NOT IN ('CANCELLED', 'EXPIRED')
        AND b."priceSnapshotVnd" > 0
        AND paid.net >= b."priceSnapshotVnd"
        ${search}
      ORDER BY b."createdAt" DESC LIMIT 20
    `;
    return rows.map((row) => ({ ...row, paidVnd: Number(row.paidVnd) }));
  }

  async detail(id: string) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id }, include: listInclude });
    if (!invoice) throw new NotFoundException('Không tìm thấy hóa đơn.');
    const paid = await this.prisma.$queryRaw<{ net: bigint }[]>`
      ${CASH_EVENTS}
      SELECT COALESCE(SUM(amount_vnd), 0)::bigint AS net
      FROM cash_events WHERE booking_id = ${invoice.bookingId}::uuid
    `;
    return {
      ...invoice, number: numberOf(invoice),
      currentNetPaidVnd: Number(paid[0]?.net ?? 0),
    };
  }

  async issue(user: AuthUser, bookingId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
      const existing = await tx.invoice.findUnique({ where: { bookingId } });
      if (existing) {
        if (existing.status === 'VOID')
          throw new ConflictException('Hóa đơn của lịch đặt đã hủy; không thể phát hành lại cùng số.');
        return { ...existing, number: numberOf(existing) };
      }
      const booking = await tx.shootBooking.findUnique({
        where: { id: bookingId },
        include: { addOns: { select: { nameSnapshot: true, priceSnapshotVnd: true } } },
      });
      if (!booking) throw new NotFoundException('Không tìm thấy lịch đặt.');
      if (['CANCELLED', 'EXPIRED'].includes(booking.status) || !booking.priceSnapshotVnd || booking.priceSnapshotVnd <= 0)
        throw new ConflictException('Lịch đặt chưa đủ điều kiện lập hóa đơn.');
      const paid = await tx.$queryRaw<{ net: bigint }[]>`
        ${CASH_EVENTS}
        SELECT COALESCE(SUM(amount_vnd), 0)::bigint AS net
        FROM cash_events WHERE booking_id = ${bookingId}::uuid
      `;
      const net = Number(paid[0]?.net ?? 0);
      if (net < booking.priceSnapshotVnd)
        throw new ConflictException('Lịch đặt chưa được thanh toán đủ.');
      const studio = await tx.studioSettings.findUnique({ where: { id: 'lumora' } });
      const addOnTotal = booking.addOns.reduce((sum, item) => sum + item.priceSnapshotVnd, 0);
      const base = booking.basePriceSnapshotVnd ?? booking.priceSnapshotVnd - addOnTotal;
      const items = base >= 0 && base + addOnTotal === booking.priceSnapshotVnd
        ? [
            { name: booking.packageNameSnapshot || 'Dịch vụ chụp ảnh', amountVnd: base },
            ...booking.addOns.map((item) => ({ name: item.nameSnapshot, amountVnd: item.priceSnapshotVnd })),
          ]
        : [{ name: booking.packageNameSnapshot || 'Dịch vụ chụp ảnh', amountVnd: booking.priceSnapshotVnd }];
      const invoice = await tx.invoice.create({
        data: {
          bookingId, customerName: booking.customerName,
          customerEmail: booking.customerEmail, customerPhone: booking.customerPhone,
          studioName: studio?.name || 'Lumora Studio',
          studioAddress: studio?.address, studioEmail: studio?.contactEmail,
          studioPhone: studio?.contactPhone,
          items, totalVnd: booking.priceSnapshotVnd, receivedAtIssueVnd: net,
          issuedById: user.id,
        },
      });
      return { ...invoice, number: numberOf(invoice) };
    });
  }

  async void(user: AuthUser, id: string, reason: string) {
    const result = await this.prisma.invoice.updateMany({
      where: { id, status: 'ISSUED' },
      data: { status: 'VOID', voidReason: reason.trim(), voidedAt: new Date(), voidedById: user.id },
    });
    if (!result.count) {
      const found = await this.prisma.invoice.findUnique({ where: { id }, select: { id: true } });
      if (!found) throw new NotFoundException('Không tìm thấy hóa đơn.');
      throw new ConflictException('Hóa đơn đã được hủy trước đó.');
    }
    return this.detail(id);
  }
}
