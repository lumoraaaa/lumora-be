import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { localDayStart } from '../shoots/photographer-stats.js';
import type { DashboardPeriod } from './dashboard.dto.js';

const DAY_MS = 86_400_000;
const PERIOD_DAYS: Record<DashboardPeriod, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};
const scheduledStatuses = [
  'CONFIRMED',
  'ASSIGNED',
  'DEPOSIT_PAID',
  'RESCHEDULE_REQUESTED',
  'IN_PROGRESS',
] as const;

/**
 * One recognized receipt per Payment. A successful transaction supplies its
 * actual event time; legacy/manual rows without any transaction use createdAt.
 * Late and review-only events are never treated as revenue. Completed refunds
 * are separate negative cash events, so deposits, final payments and refunds
 * cannot be counted twice when Payment.status changes later.
 */
export const CASH_EVENTS = Prisma.sql`
  WITH transaction_state AS (
    SELECT t."paymentId",
      MIN(t."createdAt") FILTER (WHERE t.outcome = 'SUCCEEDED') AS succeeded_at
    FROM "PaymentTransaction" t
    GROUP BY t."paymentId"
  ), recognized_payments AS (
    SELECT p.id, p."bookingId", p.kind::text AS kind,
      p."receivedVnd"::bigint AS amount_vnd,
      COALESCE(ts.succeeded_at, p."createdAt") AS occurred_at
    FROM "Payment" p
    LEFT JOIN transaction_state ts ON ts."paymentId" = p.id
    WHERE p."receivedVnd" > 0
      AND (ts.succeeded_at IS NOT NULL OR (
        ts."paymentId" IS NULL
        AND p.status IN ('SUCCEEDED', 'REFUND_PENDING', 'REFUNDED')
      ))
  ), cash_events AS (
    SELECT ('payment:' || rp.id::text) AS event_id, rp.id AS payment_id,
      rp."bookingId" AS booking_id, rp.kind, rp.amount_vnd,
      rp.occurred_at
    FROM recognized_payments rp
    UNION ALL
    SELECT ('refund:' || r.id::text), rp.id, rp."bookingId", 'REFUND',
      -r."amountVnd"::bigint, COALESCE(r."completedAt", r."createdAt")
    FROM "Refund" r
    JOIN recognized_payments rp ON rp.id = r."paymentId"
    WHERE r.status = 'COMPLETED'
  )
`;

type Money = number | bigint | null;
const amount = (value: Money | undefined) => Number(value ?? 0);

type FinancialRow = {
  revenue: bigint | null;
  previous_revenue: bigint | null;
  receipts: bigint | null;
  deposits: bigint | null;
  finals: bigint | null;
  refunds: bigint | null;
};
type BookingKpiRow = {
  bookings: bigint;
  previous_bookings: bigint;
  cancelled: bigint;
  previous_cancelled: bigint;
  booked_value: bigint | null;
  previous_booked_value: bigint | null;
  priced_bookings: bigint;
  previous_priced_bookings: bigint;
};
type SeriesRow = {
  date: string;
  revenue_vnd: bigint;
  receipts_vnd: bigint;
  refunds_vnd: bigint;
  bookings: bigint;
};
type BookingRow = {
  id: string;
  code: string | null;
  customerName: string;
  packageNameSnapshot: string | null;
  startAt: Date;
  endAt: Date;
  status: string;
  photographer: { displayName: string };
};

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async get(period: DashboardPeriod) {
    const now = new Date();
    const days = PERIOD_DAYS[period];
    const start = new Date(now.getTime() - days * DAY_MS);
    const previousStart = new Date(start.getTime() - days * DAY_MS);
    const todayStart = localDayStart(now);
    const tomorrowStart = new Date(todayStart.getTime() + DAY_MS);
    const weekEnd = new Date(tomorrowStart.getTime() + 7 * DAY_MS);

    const [kpis, trend, operations, services, staff, customers, activity] =
      await Promise.all([
        this.kpis(start, previousStart, now),
        this.trend(start, now),
        this.operations(now, todayStart, tomorrowStart, weekEnd),
        this.services(start, now),
        this.staff(start, now, weekEnd),
        this.customers(start, now),
        this.activity(),
      ]);

    return {
      period: {
        key: period,
        startAt: start.toISOString(),
        endAt: now.toISOString(),
        previousStartAt: previousStart.toISOString(),
        previousEndAt: start.toISOString(),
        timeZone: 'Asia/Ho_Chi_Minh',
      },
      kpis,
      trend,
      operations,
      services,
      staff,
      customers: { new: kpis.newCustomers, ...customers },
      activity,
    };
  }

  private async kpis(start: Date, previousStart: Date, end: Date) {
    const [
      financialRows,
      bookingRows,
      newCustomers,
      previousNewCustomers,
      debtRows,
    ] = await Promise.all([
      this.prisma.$queryRaw<FinancialRow[]>`
          ${CASH_EVENTS}
          SELECT
            COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end}), 0)::bigint AS revenue,
            COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${previousStart} AND occurred_at < ${start}), 0)::bigint AS previous_revenue,
            COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND amount_vnd > 0), 0)::bigint AS receipts,
            COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND kind = 'DEPOSIT'), 0)::bigint AS deposits,
            COALESCE(SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND kind = 'FINAL'), 0)::bigint AS finals,
            COALESCE(-SUM(amount_vnd) FILTER (WHERE occurred_at >= ${start} AND occurred_at < ${end} AND kind = 'REFUND'), 0)::bigint AS refunds
          FROM cash_events
        `,
      this.prisma.$queryRaw<BookingKpiRow[]>`
          SELECT
            COUNT(*) FILTER (WHERE b."createdAt" >= ${start} AND b."createdAt" < ${end})::bigint AS bookings,
            COUNT(*) FILTER (WHERE b."createdAt" >= ${previousStart} AND b."createdAt" < ${start})::bigint AS previous_bookings,
            COUNT(*) FILTER (WHERE b."createdAt" >= ${start} AND b."createdAt" < ${end} AND b.status = 'CANCELLED')::bigint AS cancelled,
            COUNT(*) FILTER (WHERE b."createdAt" >= ${previousStart} AND b."createdAt" < ${start} AND b.status = 'CANCELLED')::bigint AS previous_cancelled,
            COALESCE(SUM(b."priceSnapshotVnd") FILTER (WHERE b."createdAt" >= ${start} AND b."createdAt" < ${end} AND b.status <> 'CANCELLED'), 0)::bigint AS booked_value,
            COALESCE(SUM(b."priceSnapshotVnd") FILTER (WHERE b."createdAt" >= ${previousStart} AND b."createdAt" < ${start} AND b.status <> 'CANCELLED'), 0)::bigint AS previous_booked_value,
            COUNT(b."priceSnapshotVnd") FILTER (WHERE b."createdAt" >= ${start} AND b."createdAt" < ${end} AND b.status <> 'CANCELLED')::bigint AS priced_bookings,
            COUNT(b."priceSnapshotVnd") FILTER (WHERE b."createdAt" >= ${previousStart} AND b."createdAt" < ${start} AND b.status <> 'CANCELLED')::bigint AS previous_priced_bookings
          FROM "ShootBooking" b
          WHERE b."createdAt" >= ${previousStart} AND b."createdAt" < ${end}
            AND b.status <> 'EXPIRED'
        `,
      this.prisma.user.count({
        where: { role: 'CUSTOMER', createdAt: { gte: start, lt: end } },
      }),
      this.prisma.user.count({
        where: {
          role: 'CUSTOMER',
          createdAt: { gte: previousStart, lt: start },
        },
      }),
      this.prisma.$queryRaw<{ debt: bigint | null }[]>`
          ${CASH_EVENTS}
          , paid AS (
            SELECT booking_id, SUM(amount_vnd)::bigint AS net_total
            FROM cash_events
            GROUP BY booking_id
          )
          SELECT COALESCE(SUM(GREATEST(0,
            b."priceSnapshotVnd"::bigint - COALESCE(paid.net_total, 0)
          )), 0)::bigint AS debt
          FROM "ShootBooking" b
          LEFT JOIN paid ON paid.booking_id = b.id
          WHERE b.status IN ('SHOT', 'PHOTO_SELECTION', 'EDITING', 'DELIVERED', 'COMPLETED')
            AND b."priceSnapshotVnd" > 0
        `,
    ]);
    const money = financialRows[0];
    const bookings = bookingRows[0];
    const bookingCount = amount(bookings.bookings);
    const previousBookingCount = amount(bookings.previous_bookings);
    const pricedCount = amount(bookings.priced_bookings);
    const previousPricedCount = amount(bookings.previous_priced_bookings);
    return {
      revenueVnd: amount(money.revenue),
      previousRevenueVnd: amount(money.previous_revenue),
      grossReceiptsVnd: amount(money.receipts),
      depositsVnd: amount(money.deposits),
      finalPaymentsVnd: amount(money.finals),
      refundsVnd: amount(money.refunds),
      bookings: bookingCount,
      previousBookings: previousBookingCount,
      newCustomers,
      previousNewCustomers,
      averageBookingVnd: pricedCount
        ? Math.round(amount(bookings.booked_value) / pricedCount)
        : null,
      previousAverageBookingVnd: previousPricedCount
        ? Math.round(
            amount(bookings.previous_booked_value) / previousPricedCount,
          )
        : null,
      receivablesVnd: amount(debtRows[0]?.debt),
      cancellationRate: bookingCount
        ? Math.round((amount(bookings.cancelled) / bookingCount) * 1000) / 10
        : null,
      previousCancellationRate: previousBookingCount
        ? Math.round(
            (amount(bookings.previous_cancelled) / previousBookingCount) * 1000,
          ) / 10
        : null,
    };
  }

  private async trend(start: Date, end: Date) {
    const rows = await this.prisma.$queryRaw<SeriesRow[]>`
      ${CASH_EVENTS}
      , days AS (
        SELECT generate_series(
          (${start}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
          (${end}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
          interval '1 day'
        )::date AS day
      ), money AS (
        SELECT (occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
          SUM(amount_vnd)::bigint AS revenue_vnd,
          SUM(amount_vnd) FILTER (WHERE amount_vnd > 0)::bigint AS receipts_vnd,
          -SUM(amount_vnd) FILTER (WHERE amount_vnd < 0)::bigint AS refunds_vnd
        FROM cash_events WHERE occurred_at >= ${start} AND occurred_at < ${end}
        GROUP BY 1
      ), bookings AS (
        SELECT (b."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
          COUNT(*)::bigint AS bookings
        FROM "ShootBooking" b
        WHERE b."createdAt" >= ${start} AND b."createdAt" < ${end}
          AND b.status <> 'EXPIRED'
        GROUP BY 1
      )
      SELECT days.day::text AS date,
        COALESCE(money.revenue_vnd, 0)::bigint AS revenue_vnd,
        COALESCE(money.receipts_vnd, 0)::bigint AS receipts_vnd,
        COALESCE(money.refunds_vnd, 0)::bigint AS refunds_vnd,
        COALESCE(bookings.bookings, 0)::bigint AS bookings
      FROM days
      LEFT JOIN money ON money.day = days.day
      LEFT JOIN bookings ON bookings.day = days.day
      ORDER BY days.day
    `;
    return rows.map((row) => ({
      date: row.date,
      revenueVnd: amount(row.revenue_vnd),
      receiptsVnd: amount(row.receipts_vnd),
      refundsVnd: amount(row.refunds_vnd),
      bookings: amount(row.bookings),
    }));
  }

  private async operations(
    now: Date,
    todayStart: Date,
    tomorrowStart: Date,
    weekEnd: Date,
  ) {
    const select = {
      id: true,
      code: true,
      customerName: true,
      packageNameSnapshot: true,
      startAt: true,
      endAt: true,
      status: true,
      photographer: { select: { displayName: true } },
    } as const;
    const [
      today,
      upcoming,
      reschedules,
      refunds,
      reviews,
      payments,
      deliveries,
      support,
    ] = await Promise.all([
      this.prisma.shootBooking.findMany({
        where: {
          startAt: { gte: todayStart, lt: tomorrowStart },
          status: { in: [...scheduledStatuses] },
        },
        select,
        orderBy: { startAt: 'asc' },
        take: 6,
      }),
      this.prisma.shootBooking.findMany({
        where: {
          startAt: { gte: tomorrowStart, lt: weekEnd },
          status: { in: [...scheduledStatuses] },
        },
        select,
        orderBy: { startAt: 'asc' },
        take: 6,
      }),
      this.prisma.bookingRescheduleRequest.count({
        where: { status: 'PENDING' },
      }),
      this.prisma.refund.count({ where: { status: 'PENDING' } }),
      this.prisma.bookingReview.count({ where: { status: 'PENDING' } }),
      this.prisma.payment.count({
        where: { status: { in: ['NEEDS_REVIEW', 'LATE_PAID'] } },
      }),
      this.prisma.shootBooking.count({
        where: {
          deliveryDueAt: { lt: now },
          status: { in: ['SHOT', 'PHOTO_SELECTION', 'EDITING'] },
        },
      }),
      this.prisma.supportTicket.count({
        where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
      }),
    ]);
    const present = (item: BookingRow) => ({
      id: item.id,
      code: item.code,
      customerName: item.customerName,
      packageName: item.packageNameSnapshot,
      startAt: item.startAt.toISOString(),
      endAt: item.endAt.toISOString(),
      status: item.status,
      photographerName: item.photographer.displayName,
    });
    return {
      today: today.map(present),
      upcoming: upcoming.map(present),
      tasks: [
        {
          label: 'Yêu cầu đổi lịch',
          count: reschedules,
          href: '/admin/bookings',
        },
        {
          label: 'Hoàn tiền chờ xử lý',
          count: refunds,
          href: '/admin/payments',
        },
        {
          label: 'Thanh toán cần đối soát',
          count: payments,
          href: '/admin/payments',
        },
        {
          label: 'Ảnh bàn giao quá hạn',
          count: deliveries,
          href: '/admin/bookings',
        },
        { label: 'Yêu cầu hỗ trợ', count: support, href: '/admin/support' },
        { label: 'Đánh giá chờ duyệt', count: reviews, href: '/admin/reviews' },
      ],
    };
  }

  private async services(start: Date, end: Date) {
    const [packages, categories] = await Promise.all([
      this.prisma.$queryRaw<
        {
          id: string;
          name: string;
          bookings: bigint;
          booked_value_vnd: bigint;
        }[]
      >`
        SELECT b."packageId"::text AS id,
          COALESCE(MAX(b."packageNameSnapshot"), MAX(p.name), 'Gói chụp') AS name,
          COUNT(*)::bigint AS bookings,
          COALESCE(SUM(b."priceSnapshotVnd"), 0)::bigint AS booked_value_vnd
        FROM "ShootBooking" b
        LEFT JOIN "ServicePackage" p ON p.id = b."packageId"
        WHERE b."createdAt" >= ${start} AND b."createdAt" < ${end}
          AND b.status NOT IN ('CANCELLED', 'EXPIRED')
          AND b."packageId" IS NOT NULL
        GROUP BY b."packageId"
        ORDER BY bookings DESC, booked_value_vnd DESC
        LIMIT 6
      `,
      this.prisma.$queryRaw<
        {
          id: string;
          name: string;
          revenue_vnd: bigint;
          receipts_vnd: bigint;
        }[]
      >`
        ${CASH_EVENTS}
        SELECT COALESCE(c.id::text, 'unassigned') AS id,
          COALESCE(c.name, 'Chưa phân loại') AS name,
          SUM(e.amount_vnd)::bigint AS revenue_vnd,
          COALESCE(SUM(e.amount_vnd) FILTER (WHERE e.amount_vnd > 0), 0)::bigint AS receipts_vnd
        FROM cash_events e
        JOIN "ShootBooking" b ON b.id = e.booking_id
        LEFT JOIN "ServicePackage" p ON p.id = b."packageId"
        LEFT JOIN "ServiceCategory" c ON c.id = p."categoryId"
        WHERE e.occurred_at >= ${start} AND e.occurred_at < ${end}
        GROUP BY c.id, c.name
        ORDER BY revenue_vnd DESC
      `,
    ]);
    return {
      packages: packages.map((row) => ({
        id: row.id,
        name: row.name,
        bookings: amount(row.bookings),
        bookedValueVnd: amount(row.booked_value_vnd),
      })),
      categories: categories.map((row) => ({
        id: row.id,
        name: row.name,
        revenueVnd: amount(row.revenue_vnd),
        receiptsVnd: amount(row.receipts_vnd),
      })),
    };
  }

  private async staff(start: Date, now: Date, weekEnd: Date) {
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        name: string;
        shoots: bigint;
        completed: bigint;
        upcoming: bigint;
        delivered: bigint;
        on_time: bigint;
      }[]
    >`
      SELECT p.id::text AS id, p."displayName" AS name,
        COUNT(b.id) FILTER (
          WHERE b."startAt" >= ${start} AND b."startAt" < ${now}
            AND b.status NOT IN ('CANCELLED', 'EXPIRED')
        )::bigint AS shoots,
        COUNT(b.id) FILTER (
          WHERE b."startAt" >= ${start} AND b."startAt" < ${now}
            AND b.status = 'COMPLETED'
        )::bigint AS completed,
        COUNT(b.id) FILTER (
          WHERE b."startAt" >= ${now} AND b."startAt" < ${weekEnd}
            AND b.status IN ('CONFIRMED', 'ASSIGNED', 'DEPOSIT_PAID', 'RESCHEDULE_REQUESTED')
        )::bigint AS upcoming,
        COUNT(b.id) FILTER (
          WHERE b."deliveredAt" >= ${start} AND b."deliveredAt" < ${now}
            AND b."deliveryDueAt" IS NOT NULL
        )::bigint AS delivered,
        COUNT(b.id) FILTER (
          WHERE b."deliveredAt" >= ${start} AND b."deliveredAt" < ${now}
            AND b."deliveryDueAt" IS NOT NULL
            AND b."deliveredAt" <= b."deliveryDueAt"
        )::bigint AS on_time
      FROM "PhotographerProfile" p
      JOIN "User" u ON u.id = p."userId" AND u.status = 'ACTIVE'
      LEFT JOIN "ShootBooking" b ON b."photographerId" = p.id
        AND ((b."startAt" >= ${start} AND b."startAt" < ${weekEnd})
          OR (b."deliveredAt" >= ${start} AND b."deliveredAt" < ${now}))
      GROUP BY p.id, p."displayName"
      ORDER BY shoots DESC, upcoming DESC, p."displayName"
      LIMIT 8
    `;
    return rows.map((row) => {
      const delivered = amount(row.delivered);
      return {
        id: row.id,
        name: row.name,
        shoots: amount(row.shoots),
        completed: amount(row.completed),
        upcoming: amount(row.upcoming),
        onTimeRate: delivered
          ? Math.round((amount(row.on_time) / delivered) * 100)
          : null,
      };
    });
  }

  private async customers(start: Date, end: Date) {
    const [repeatRows, topRows] = await Promise.all([
      this.prisma.$queryRaw<{ repeat: bigint }[]>`
        WITH customer_bookings AS (
          SELECT b."customerId", COUNT(*)::bigint AS lifetime,
            COUNT(*) FILTER (
              WHERE b."createdAt" >= ${start} AND b."createdAt" < ${end}
            )::bigint AS in_period
          FROM "ShootBooking" b
          WHERE b."customerId" IS NOT NULL
            AND b.status NOT IN ('CANCELLED', 'EXPIRED')
          GROUP BY b."customerId"
        )
        SELECT COUNT(*)::bigint AS repeat
        FROM customer_bookings
        WHERE lifetime >= 2 AND in_period > 0
      `,
      this.prisma.$queryRaw<
        { id: string; name: string; bookings: bigint; net_paid_vnd: bigint }[]
      >`
        ${CASH_EVENTS}
        , customer_money AS (
          SELECT b."customerId", SUM(e.amount_vnd)::bigint AS net_paid_vnd
          FROM cash_events e
          JOIN "ShootBooking" b ON b.id = e.booking_id
          WHERE b."customerId" IS NOT NULL
          GROUP BY b."customerId"
        ), customer_bookings AS (
          SELECT b."customerId", COUNT(*)::bigint AS bookings
          FROM "ShootBooking" b
          WHERE b."customerId" IS NOT NULL
            AND b.status NOT IN ('CANCELLED', 'EXPIRED')
          GROUP BY b."customerId"
        )
        SELECT u.id::text AS id, u.name,
          COALESCE(cb.bookings, 0)::bigint AS bookings,
          cm.net_paid_vnd
        FROM customer_money cm
        JOIN "User" u ON u.id = cm."customerId" AND u.role = 'CUSTOMER'
        LEFT JOIN customer_bookings cb ON cb."customerId" = u.id
        WHERE cm.net_paid_vnd > 0
        ORDER BY cm.net_paid_vnd DESC, u.name
        LIMIT 5
      `,
    ]);
    return {
      repeat: amount(repeatRows[0]?.repeat),
      top: topRows.map((row) => ({
        id: row.id,
        name: row.name,
        bookings: amount(row.bookings),
        netPaidVnd: amount(row.net_paid_vnd),
      })),
    };
  }

  private async activity() {
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        kind: string;
        booking_id: string;
        payment_id: string | null;
        code: string | null;
        customer_name: string;
        amount_vnd: bigint;
        status: string | null;
        occurred_at: Date;
      }[]
    >`
      ${CASH_EVENTS}
      SELECT event_id AS id, kind, e.booking_id::text AS booking_id,
        e.payment_id::text AS payment_id, b.code,
        b."customerName" AS customer_name,
        e.amount_vnd, NULL::text AS status, e.occurred_at
      FROM cash_events e
      JOIN "ShootBooking" b ON b.id = e.booking_id
      UNION ALL
      SELECT ('status:' || h.id::text), 'STATUS', b.id::text,
        NULL::text, b.code, b."customerName", 0::bigint,
        h."toStatus"::text, h."createdAt"
      FROM "ShootStatusHistory" h
      JOIN "ShootBooking" b ON b.id = h."bookingId"
      ORDER BY occurred_at DESC
      LIMIT 10
    `;
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      bookingId: row.booking_id,
      code: row.code,
      customerName: row.customer_name,
      amountVnd: amount(row.amount_vnd),
      status: row.status,
      occurredAt: row.occurred_at.toISOString(),
      href:
        row.kind === 'STATUS'
          ? `/admin/bookings/${row.booking_id}`
          : `/admin/payments/${row.payment_id}`,
    }));
  }
}
