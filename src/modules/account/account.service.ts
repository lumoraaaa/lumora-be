import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ShootStatus } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../auth/auth.types.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { customerBookingGroups } from '../bookings/bookings.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { ChangePasswordDto, UpdateAccountDto } from './account.dto.js';

const nextShootStatuses: ShootStatus[] = [
  'DEPOSIT_PAID',
  'ASSIGNED',
  'CONFIRMED',
  'RESCHEDULE_REQUESTED',
  'IN_PROGRESS',
];

/** Short, human readable device label from a User-Agent string. */
export function deviceLabel(userAgent: string | null) {
  if (!userAgent) return 'Thiết bị không xác định';
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : null;
  const os = /iPhone|iPad/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Mac OS X/.test(userAgent)
        ? 'macOS'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : null;
  return [browser, os].filter(Boolean).join(' · ') || 'Trình duyệt khác';
}

@Injectable()
export class AccountService {
  constructor(private readonly prisma: PrismaService) {}

  async profile(user: AuthUser) {
    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        emailNotifications: true,
        createdAt: true,
      },
    });
    if (!account) throw new NotFoundException();
    return account;
  }

  async update(user: AuthUser, dto: UpdateAccountDto) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        name: dto.name?.trim(),
        phone: dto.phone === undefined ? undefined : dto.phone || null,
        emailNotifications: dto.emailNotifications,
      },
    });
    return this.profile(user);
  }

  /**
   * Changes the password after checking the current one and signs out every
   * other device; the current session stays signed in.
   */
  async changePassword(user: AuthUser, dto: ChangePasswordDto) {
    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (
      !account?.passwordHash ||
      !(await verifyPassword(dto.currentPassword, account.passwordHash))
    )
      throw new UnauthorizedException('Mật khẩu hiện tại không đúng.');
    if (dto.currentPassword === dto.newPassword)
      throw new BadRequestException(
        'Mật khẩu mới phải khác mật khẩu hiện tại.',
      );
    const passwordHash = await hashPassword(dto.newPassword);
    const revoked = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      // Password-reset links issued before the change must stop working.
      await tx.authToken.updateMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: new Date() },
      });
      return tx.authSession.updateMany({
        where: {
          userId: user.id,
          revokedAt: null,
          ...(user.sessionId ? { id: { not: user.sessionId } } : {}),
        },
        data: { revokedAt: new Date() },
      });
    });
    return { ok: true, signedOutSessions: revoked.count };
  }

  async sessions(user: AuthUser) {
    const rows = await this.prisma.authSession.findMany({
      where: {
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        updatedAt: true,
        expiresAt: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      device: deviceLabel(row.userAgent),
      ipAddress: row.ipAddress,
      signedInAt: row.createdAt,
      lastActiveAt: row.updatedAt,
      expiresAt: row.expiresAt,
      current: row.id === user.sessionId,
    }));
  }

  async revokeSession(user: AuthUser, id: string) {
    if (id === user.sessionId)
      throw new BadRequestException(
        'Dùng nút Đăng xuất để thoát khỏi thiết bị đang dùng.',
      );
    const result = await this.prisma.authSession.updateMany({
      where: { id, userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count)
      throw new NotFoundException('Không tìm thấy phiên đăng nhập.');
    return this.sessions(user);
  }

  async revokeOtherSessions(user: AuthUser) {
    await this.prisma.authSession.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        ...(user.sessionId ? { id: { not: user.sessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    return this.sessions(user);
  }

  /** Customer home: next shoot, what needs the customer now, and totals. */
  async overview(user: AuthUser) {
    const now = new Date();
    const select = {
      id: true,
      code: true,
      status: true,
      startAt: true,
      endAt: true,
      location: true,
      packageNameSnapshot: true,
      priceSnapshotVnd: true,
      depositSnapshotVnd: true,
      holdExpiresAt: true,
      selectionSubmittedAt: true,
      deliveryDueAt: true,
      photographer: { select: { displayName: true } },
    } as const;
    const [next, pending, selection, delivered, refunds, groups, paid] =
      await Promise.all([
        this.prisma.shootBooking.findFirst({
          where: {
            customerId: user.id,
            status: { in: nextShootStatuses },
            endAt: { gt: now },
          },
          orderBy: { startAt: 'asc' },
          select,
        }),
        this.prisma.shootBooking.findMany({
          where: {
            customerId: user.id,
            status: 'PENDING_DEPOSIT',
            holdExpiresAt: { gt: now },
          },
          orderBy: { holdExpiresAt: 'asc' },
          select,
        }),
        this.prisma.shootBooking.findMany({
          where: {
            customerId: user.id,
            status: 'PHOTO_SELECTION',
            selectionSubmittedAt: null,
          },
          orderBy: { startAt: 'asc' },
          select,
        }),
        this.prisma.shootBooking.findMany({
          where: { customerId: user.id, status: 'DELIVERED' },
          orderBy: { startAt: 'asc' },
          select,
        }),
        this.prisma.refund.findMany({
          where: {
            status: 'PENDING',
            method: { in: ['BANK_TRANSFER', 'SEPAY'] },
            recipientAccountNumber: null,
            payment: { booking: { customerId: user.id } },
          },
          select: {
            amountVnd: true,
            payment: { select: { booking: { select } } },
          },
        }),
        this.prisma.shootBooking.groupBy({
          by: ['status'],
          where: { customerId: user.id },
          _count: { _all: true },
        }),
        this.prisma.payment.aggregate({
          where: { booking: { customerId: user.id } },
          _sum: { receivedVnd: true },
        }),
      ]);
    const count = (statuses: ShootStatus[]) =>
      groups
        .filter((group) => statuses.includes(group.status))
        .reduce((sum, group) => sum + group._count._all, 0);
    return {
      nextShoot: next,
      actions: [
        ...pending.map((booking) => ({
          type: 'PAY_DEPOSIT' as const,
          booking,
        })),
        ...refunds.map((refund) => ({
          type: 'REFUND_ACCOUNT' as const,
          booking: refund.payment.booking,
          amountVnd: refund.amountVnd,
        })),
        ...selection.map((booking) => ({
          type: 'SELECT_PHOTOS' as const,
          booking,
        })),
        ...delivered.map((booking) => ({
          type: 'REVIEW_DELIVERY' as const,
          booking,
        })),
      ],
      counts: {
        upcoming: count(customerBookingGroups.upcoming),
        production: count(customerBookingGroups.production),
        done: count(customerBookingGroups.done),
        closed: count(customerBookingGroups.closed),
      },
      paidVnd: paid._sum.receivedVnd ?? 0,
    };
  }
}
