import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { CASH_EVENTS } from '../dashboard/dashboard.service.js';
import type { RevenueQueryDto } from './finance.dto.js';

const DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const;
const asNumber = (value: bigint | null | undefined) => Number(value ?? 0);

type SummaryRow = {
  net: bigint;
  previous: bigint;
  receipts: bigint;
  deposits: bigint;
  finals: bigint;
  refunds: bigint;
  events: bigint;
};
type TrendRow = { date: string; receipts: bigint; refunds: bigint; net: bigint };
type CategoryRow = { id: string | null; name: string; receipts: bigint; refunds: bigint; net: bigint };
type LedgerRow = {
  id: string;
  paymentId: string;
  bookingId: string;
  bookingCode: string | null;
  customerName: string;
  kind: 'DEPOSIT' | 'FINAL' | 'REFUND';
  amountVnd: bigint;
  occurredAt: Date;
};

@Injectable()
export class RevenueService {
  constructor(private readonly prisma: PrismaService) {}

  async report(query: RevenueQueryDto) {
    const end = new Date();
    const start = new Date(end.getTime() - DAYS[query.period] * 86_400_000);
    const previousStart = new Date(start.getTime() - DAYS[query.period] * 86_400_000);
    const like = query.q?.trim()
      ? `%${query.q.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%`
      : null;
    const filters: Prisma.Sql[] = [
      Prisma.sql`e.occurred_at >= ${start}`,
      Prisma.sql`e.occurred_at < ${end}`,
    ];
    if (query.status) filters.push(Prisma.sql`e.kind = ${query.status}`);
    if (like)
      filters.push(Prisma.sql`(b.code ILIKE ${like} OR b."customerName" ILIKE ${like})`);
    const where = Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}`;
    const sortColumn = query.sort === 'amountVnd'
      ? Prisma.sql`e.amount_vnd`
      : Prisma.sql`e.occurred_at`;
    const sortOrder = query.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const [summaryRows, trendRows, categoryRows, ledgerRows, countRows] = await Promise.all([
      this.prisma.$queryRaw<SummaryRow[]>`
        ${CASH_EVENTS}
        SELECT
          COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end}), 0)::bigint AS net,
          COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${previousStart} AND occurred_at < ${start}), 0)::bigint AS previous,
          COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND amount_vnd > 0), 0)::bigint AS receipts,
          COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND kind = 'DEPOSIT'), 0)::bigint AS deposits,
          COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND kind = 'FINAL'), 0)::bigint AS finals,
          COALESCE(-SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND kind = 'REFUND'), 0)::bigint AS refunds,
          COUNT(*) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end})::bigint AS events
        FROM cash_events
        WHERE occurred_at >= ${previousStart} AND occurred_at < ${end}
      `,
      this.prisma.$queryRaw<TrendRow[]>`
        ${CASH_EVENTS}
        , days AS (
          SELECT generate_series(
            (${start}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
            (${end}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
            interval '1 day'
          )::date AS day
        ), money AS (
          SELECT (occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
            SUM(amount_vnd) FILTER (WHERE amount_vnd > 0)::bigint AS receipts,
            -SUM(amount_vnd) FILTER (WHERE amount_vnd < 0)::bigint AS refunds,
            SUM(amount_vnd)::bigint AS net
          FROM cash_events
          WHERE occurred_at >= ${start} AND occurred_at < ${end}
          GROUP BY 1
        )
        SELECT days.day::text AS date,
          COALESCE(money.receipts, 0)::bigint AS receipts,
          COALESCE(money.refunds, 0)::bigint AS refunds,
          COALESCE(money.net, 0)::bigint AS net
        FROM days LEFT JOIN money ON money.day = days.day ORDER BY days.day
      `,
      this.prisma.$queryRaw<CategoryRow[]>`
        ${CASH_EVENTS}
        SELECT c.id, COALESCE(c.name, 'Không có danh mục') AS name,
          COALESCE(SUM(e.amount_vnd) FILTER (WHERE e.amount_vnd > 0), 0)::bigint AS receipts,
          COALESCE(-SUM(e.amount_vnd) FILTER (WHERE e.amount_vnd < 0), 0)::bigint AS refunds,
          SUM(e.amount_vnd)::bigint AS net
        FROM cash_events e
        JOIN "ShootBooking" b ON b.id = e.booking_id
        LEFT JOIN "ServicePackage" p ON p.id = b."packageId"
        LEFT JOIN "ServiceCategory" c ON c.id = p."categoryId"
        WHERE e.occurred_at >= ${start} AND e.occurred_at < ${end}
        GROUP BY c.id, c.name ORDER BY net DESC
      `,
      this.prisma.$queryRaw<LedgerRow[]>`
        ${CASH_EVENTS}
        SELECT e.event_id AS id, e.payment_id AS "paymentId", e.booking_id AS "bookingId",
          b.code AS "bookingCode", b."customerName", e.kind,
          e.amount_vnd AS "amountVnd", e.occurred_at AS "occurredAt"
        FROM cash_events e JOIN "ShootBooking" b ON b.id = e.booking_id
        ${where}
        ORDER BY ${sortColumn} ${sortOrder}, e.event_id DESC
        LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}
      `,
      this.prisma.$queryRaw<{ total: bigint }[]>`
        ${CASH_EVENTS}
        SELECT COUNT(*)::bigint AS total
        FROM cash_events e JOIN "ShootBooking" b ON b.id = e.booking_id
        ${where}
      `,
    ]);
    const summary = summaryRows[0];
    return {
      period: { key: query.period, startAt: start, endAt: end, previousStartAt: previousStart, previousEndAt: start },
      summary: {
        netVnd: asNumber(summary?.net),
        previousNetVnd: asNumber(summary?.previous),
        receiptsVnd: asNumber(summary?.receipts),
        depositsVnd: asNumber(summary?.deposits),
        finalPaymentsVnd: asNumber(summary?.finals),
        refundsVnd: asNumber(summary?.refunds),
        events: asNumber(summary?.events),
      },
      trend: trendRows.map((row) => ({ date: row.date, receiptsVnd: asNumber(row.receipts), refundsVnd: asNumber(row.refunds), netVnd: asNumber(row.net) })),
      categories: categoryRows.map((row) => ({ id: row.id, name: row.name, receiptsVnd: asNumber(row.receipts), refundsVnd: asNumber(row.refunds), netVnd: asNumber(row.net) })),
      ledger: { rows: ledgerRows.map((row) => ({ ...row, amountVnd: asNumber(row.amountVnd) })), total: asNumber(countRows[0]?.total) },
    };
  }
}
