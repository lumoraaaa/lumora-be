import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { ShootStatus } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  CustomerNoteDto,
  CustomerQueryDto,
  UpdateCustomerDto,
  UpdateCustomerNoteDto,
} from './customers.dto.js';

/** Bookings that still need the customer to be able to sign in. */
const OPEN_STATUSES: ShootStatus[] = [
  'PENDING_DEPOSIT',
  'DEPOSIT_PAID',
  'ASSIGNED',
  'CONFIRMED',
  'RESCHEDULE_REQUESTED',
  'IN_PROGRESS',
  'SHOT',
  'PHOTO_SELECTION',
  'EDITING',
  'DELIVERED',
];
const UPCOMING_STATUSES: ShootStatus[] = [
  'DEPOSIT_PAID',
  'ASSIGNED',
  'CONFIRMED',
  'RESCHEDULE_REQUESTED',
];

const sortColumns: Record<CustomerQueryDto['sort'], string> = {
  createdAt: 'c."createdAt"',
  name: 'c.name',
  lastBookingAt: 'c.last_booking_at',
  nextBookingAt: 'c.next_booking_at',
  bookings: 'c.bookings',
  netPaidVnd: 'c.net_paid',
};

type Row = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
  customerTags: string[];
  createdAt: Date;
  bookings: number;
  completed: number;
  cancelled: number;
  last_booking_at: Date | null;
  next_booking_at: Date | null;
  paid: number;
  refunded: number;
  net_paid: number;
};

function cleanTags(tags?: string[]) {
  return tags === undefined
    ? undefined
    : [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
}

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value);
  // Neutralise spreadsheet formulas and quote every cell.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Customers with booking and payment aggregates, for list, sort and export. */
  private base(
    query: Pick<CustomerQueryDto, 'q' | 'status' | 'segment' | 'tag'>,
  ) {
    const filters: Prisma.Sql[] = [];
    const q = query.q?.trim();
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
      filters.push(
        Prisma.sql`(c.name ILIKE ${like} OR c.email ILIKE ${like} OR COALESCE(c.phone, '') ILIKE ${like})`,
      );
    }
    if (query.status)
      filters.push(Prisma.sql`c.status::text = ${query.status}`);
    if (query.tag)
      filters.push(Prisma.sql`${query.tag} = ANY(c."customerTags")`);
    if (query.segment === 'new')
      filters.push(Prisma.sql`c."createdAt" >= now() - interval '30 days'`);
    if (query.segment === 'upcoming')
      filters.push(Prisma.sql`c.next_booking_at IS NOT NULL`);
    if (query.segment === 'repeat') filters.push(Prisma.sql`c.completed >= 2`);
    if (query.segment === 'inactive')
      filters.push(
        Prisma.sql`c.next_booking_at IS NULL AND c."createdAt" < now() - interval '30 days' AND (c.last_booking_at IS NULL OR c.last_booking_at < now() - interval '180 days')`,
      );
    const where = filters.length
      ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}`
      : Prisma.empty;
    const upcoming = Prisma.join(
      UPCOMING_STATUSES.map((s) => Prisma.sql`${s}`),
    );
    return {
      cte: Prisma.sql`
        WITH booking_stats AS (
          SELECT b."customerId" AS id,
            COUNT(*) FILTER (WHERE b.status <> 'EXPIRED')::int AS bookings,
            COUNT(*) FILTER (WHERE b.status = 'COMPLETED')::int AS completed,
            COUNT(*) FILTER (WHERE b.status = 'CANCELLED')::int AS cancelled,
            MAX(b."startAt") FILTER (WHERE b.status NOT IN ('EXPIRED', 'CANCELLED') AND b."startAt" <= now()) AS last_booking_at,
            MIN(b."startAt") FILTER (WHERE b."startAt" > now() AND b.status::text IN (${upcoming})) AS next_booking_at
          FROM "ShootBooking" b
          WHERE b."customerId" IS NOT NULL
          GROUP BY b."customerId"
        ), money AS (
          SELECT b."customerId" AS id,
            COALESCE(SUM(p."receivedVnd"), 0)::bigint AS paid
          FROM "Payment" p JOIN "ShootBooking" b ON b.id = p."bookingId"
          WHERE b."customerId" IS NOT NULL
          GROUP BY b."customerId"
        ), refunds AS (
          SELECT b."customerId" AS id,
            COALESCE(SUM(r."amountVnd"), 0)::bigint AS refunded
          FROM "Refund" r
          JOIN "Payment" p ON p.id = r."paymentId"
          JOIN "ShootBooking" b ON b.id = p."bookingId"
          WHERE r.status = 'COMPLETED' AND b."customerId" IS NOT NULL
          GROUP BY b."customerId"
        ), c AS (
          SELECT u.id, u.name, u.email, u.phone, u.status, u."customerTags", u."createdAt",
            COALESCE(s.bookings, 0) AS bookings,
            COALESCE(s.completed, 0) AS completed,
            COALESCE(s.cancelled, 0) AS cancelled,
            s.last_booking_at, s.next_booking_at,
            COALESCE(m.paid, 0) AS paid,
            COALESCE(r.refunded, 0) AS refunded,
            COALESCE(m.paid, 0) - COALESCE(r.refunded, 0) AS net_paid
          FROM "User" u
          LEFT JOIN booking_stats s ON s.id = u.id
          LEFT JOIN money m ON m.id = u.id
          LEFT JOIN refunds r ON r.id = u.id
          WHERE u.role = 'CUSTOMER'
        )`,
      where,
    };
  }

  private present(row: Row) {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      status: row.status,
      tags: row.customerTags,
      createdAt: row.createdAt,
      bookings: Number(row.bookings),
      completed: Number(row.completed),
      cancelled: Number(row.cancelled),
      lastBookingAt: row.last_booking_at,
      nextBookingAt: row.next_booking_at,
      paidVnd: Number(row.paid),
      refundedVnd: Number(row.refunded),
      netPaidVnd: Number(row.net_paid),
    };
  }

  async list(query: CustomerQueryDto) {
    const { cte, where } = this.base(query);
    const order = Prisma.raw(
      `${sortColumns[query.sort]} ${query.order === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, c.id ASC`,
    );
    const [rows, count, summary, tags] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${cte}
        SELECT * FROM c ${where}
        ORDER BY ${order}
        LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`,
      this.prisma.$queryRaw<{ total: number }[]>`${cte}
        SELECT COUNT(*)::int AS total FROM c ${where}`,
      this.prisma.$queryRaw<
        {
          total: number;
          active: number;
          suspended: number;
          new_30d: number;
          upcoming: number;
          buyers: number;
          repeaters: number;
          net_paid: bigint;
        }[]
      >`${this.base({}).cte}
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
          COUNT(*) FILTER (WHERE status = 'SUSPENDED')::int AS suspended,
          COUNT(*) FILTER (WHERE "createdAt" >= now() - interval '30 days')::int AS new_30d,
          COUNT(*) FILTER (WHERE next_booking_at IS NOT NULL)::int AS upcoming,
          COUNT(*) FILTER (WHERE completed >= 1)::int AS buyers,
          COUNT(*) FILTER (WHERE completed >= 2)::int AS repeaters,
          COALESCE(SUM(net_paid), 0)::bigint AS net_paid
        FROM c`,
      this.prisma.$queryRaw<{ tag: string; count: number }[]>`
        SELECT tag, COUNT(*)::int AS count
        FROM "User", unnest("customerTags") AS tag
        WHERE role = 'CUSTOMER'
        GROUP BY tag ORDER BY count DESC, tag ASC LIMIT 30`,
    ]);
    const s = summary[0];
    return {
      rows: rows.map((row) => this.present(row)),
      total: count[0]?.total ?? 0,
      page: query.page,
      perPage: query.perPage,
      summary: {
        total: s.total,
        active: s.active,
        suspended: s.suspended,
        newLast30Days: s.new_30d,
        withUpcoming: s.upcoming,
        repeatRate: s.buyers
          ? Math.round((s.repeaters / s.buyers) * 100)
          : null,
        netPaidVnd: Number(s.net_paid),
      },
      tags,
    };
  }

  async exportCsv(query: CustomerQueryDto) {
    const { cte, where } = this.base(query);
    const order = Prisma.raw(
      `${sortColumns[query.sort]} ${query.order === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, c.id ASC`,
    );
    const rows = await this.prisma.$queryRaw<Row[]>`${cte}
      SELECT * FROM c ${where} ORDER BY ${order} LIMIT 5000`;
    const header = [
      'Họ tên',
      'Email',
      'Số điện thoại',
      'Trạng thái',
      'Nhãn',
      'Ngày đăng ký',
      'Số đơn',
      'Hoàn tất',
      'Đã hủy',
      'Buổi gần nhất',
      'Buổi sắp tới',
      'Đã thanh toán (VND)',
      'Đã hoàn (VND)',
      'Thực thu (VND)',
    ];
    const lines = rows.map((raw) => {
      const row = this.present(raw);
      return [
        row.name,
        row.email,
        row.phone,
        row.status,
        row.tags.join('; '),
        row.createdAt.toISOString(),
        row.bookings,
        row.completed,
        row.cancelled,
        row.lastBookingAt?.toISOString(),
        row.nextBookingAt?.toISOString(),
        row.paidVnd,
        row.refundedVnd,
        row.netPaidVnd,
      ]
        .map(csvCell)
        .join(',');
    });
    // BOM so Excel opens Vietnamese text as UTF-8.
    return `﻿${[header.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`;
  }

  private async requireCustomer(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, role: 'CUSTOMER' },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        status: true,
        customerTags: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!user) throw new NotFoundException('Không tìm thấy khách hàng.');
    return user;
  }

  async detail(id: string) {
    const user = await this.requireCustomer(id);
    const { cte } = this.base({});
    const [stats, bookings, payments, notes, lastSession] = await Promise.all([
      this.prisma.$queryRaw<
        Row[]
      >`${cte} SELECT * FROM c WHERE c.id = ${id}::uuid`,
      this.prisma.shootBooking.findMany({
        where: { customerId: id },
        orderBy: { startAt: 'desc' },
        take: 100,
        select: {
          id: true,
          code: true,
          status: true,
          startAt: true,
          endAt: true,
          location: true,
          priceSnapshotVnd: true,
          packageNameSnapshot: true,
          deliveryDueAt: true,
          createdAt: true,
          photographer: { select: { id: true, displayName: true } },
          payments: {
            select: {
              receivedVnd: true,
              refunds: {
                where: { status: 'COMPLETED' },
                select: { amountVnd: true },
              },
            },
          },
        },
      }),
      this.prisma.payment.findMany({
        where: { booking: { customerId: id } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          kind: true,
          method: true,
          status: true,
          amountVnd: true,
          receivedVnd: true,
          createdAt: true,
          booking: { select: { id: true, code: true } },
          refunds: {
            select: {
              id: true,
              amountVnd: true,
              status: true,
              createdAt: true,
              completedAt: true,
            },
          },
        },
      }),
      this.notes(id),
      this.prisma.authSession.findFirst({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    const completed = bookings.filter((b) => b.status === 'COMPLETED');
    const stat = this.present(stats[0]);
    return {
      ...user,
      tags: user.customerTags,
      lastSignInAt: lastSession?.createdAt ?? null,
      stats: {
        ...stat,
        averageOrderVnd: completed.length
          ? Math.round(
              completed.reduce((sum, b) => sum + (b.priceSnapshotVnd ?? 0), 0) /
                completed.length,
            )
          : null,
        openBookings: bookings.filter((b) => OPEN_STATUSES.includes(b.status))
          .length,
      },
      bookings: bookings.map(({ payments: bookingPayments, ...booking }) => {
        const paid = bookingPayments.reduce((sum, p) => sum + p.receivedVnd, 0);
        const refunded = bookingPayments.reduce(
          (sum, p) => sum + p.refunds.reduce((s, r) => s + r.amountVnd, 0),
          0,
        );
        return { ...booking, paidVnd: paid, refundedVnd: refunded };
      }),
      payments,
      notes,
    };
  }

  async update(id: string, dto: UpdateCustomerDto) {
    await this.requireCustomer(id);
    await this.prisma.user.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        phone: dto.phone === undefined ? undefined : dto.phone || null,
        customerTags: cleanTags(dto.tags),
      },
    });
    return this.detail(id);
  }

  async setStatus(
    admin: AuthUser,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
    reason?: string,
  ) {
    const user = await this.requireCustomer(id);
    if (user.status === status)
      throw new BadRequestException('Tài khoản đã ở trạng thái này.');
    if (user.status === 'INVITED')
      throw new BadRequestException('Tài khoản chưa được kích hoạt.');
    const note = reason?.trim();
    if (status === 'SUSPENDED') {
      if (!note || note.length < 3)
        throw new BadRequestException('Vui lòng ghi lý do khóa tài khoản.');
      const open = await this.prisma.shootBooking.count({
        where: { customerId: id, status: { in: OPEN_STATUSES } },
      });
      if (open)
        throw new ConflictException(
          `Khách còn ${open} đơn đang xử lý. Hãy hoàn tất hoặc hủy các đơn này trước khi khóa tài khoản.`,
        );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status } });
      if (status === 'SUSPENDED')
        await tx.authSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      await tx.customerNote.create({
        data: {
          customerId: id,
          authorId: admin.id,
          body:
            status === 'SUSPENDED'
              ? `Khóa tài khoản: ${note}`
              : `Mở khóa tài khoản${note ? `: ${note}` : '.'}`,
        },
      });
    });
    return this.detail(id);
  }

  notes(customerId: string) {
    return this.prisma.customerNote.findMany({
      where: { customerId },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      take: 200,
      select: {
        id: true,
        body: true,
        pinned: true,
        createdAt: true,
        updatedAt: true,
        author: { select: { id: true, name: true } },
      },
    });
  }

  async addNote(admin: AuthUser, customerId: string, dto: CustomerNoteDto) {
    await this.requireCustomer(customerId);
    await this.prisma.customerNote.create({
      data: {
        customerId,
        authorId: admin.id,
        body: dto.body.trim(),
        pinned: dto.pinned ?? false,
      },
    });
    return this.notes(customerId);
  }

  async updateNote(
    customerId: string,
    noteId: string,
    dto: UpdateCustomerNoteDto,
  ) {
    const result = await this.prisma.customerNote.updateMany({
      where: { id: noteId, customerId },
      data: { body: dto.body?.trim(), pinned: dto.pinned },
    });
    if (!result.count) throw new NotFoundException('Không tìm thấy ghi chú.');
    return this.notes(customerId);
  }

  async removeNote(customerId: string, noteId: string) {
    const result = await this.prisma.customerNote.deleteMany({
      where: { id: noteId, customerId },
    });
    if (!result.count) throw new NotFoundException('Không tìm thấy ghi chú.');
    return this.notes(customerId);
  }
}
