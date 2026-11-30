import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type {
  MemberAuditAction,
  ShootStatus,
} from '../../generated/prisma/enums.js';
import type {
  ChangeMemberRoleDto,
  InviteMemberDto,
  MemberRole,
  MemberTableQueryDto,
  RevokeMemberSessionsDto,
  SetMemberStatusDto,
} from './members.dto.js';

const STUDIO_ROLES: MemberRole[] = ['ADMIN', 'PHOTOGRAPHER'];
/** Bookings that still need their photographer. */
const OPEN_BOOKING_STATUSES: ShootStatus[] = [
  'PENDING_DEPOSIT',
  'DEPOSIT_PAID',
  'CONFIRMED',
  'ASSIGNED',
  'IN_PROGRESS',
  'SHOT',
  'PHOTO_SELECTION',
  'EDITING',
  'DELIVERED',
  'RESCHEDULE_REQUESTED',
];
const ROLE_LABEL: Record<MemberRole, string> = {
  ADMIN: 'Quản trị viên',
  PHOTOGRAPHER: 'Nhiếp ảnh gia',
};

const memberSelect = {
  id: true,
  email: true,
  name: true,
  phone: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  photographer: {
    select: { id: true, displayName: true, isAvailable: true },
  },
} satisfies Prisma.UserSelect;

type MemberRow = Prisma.UserGetPayload<{ select: typeof memberSelect }>;

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  async list(query: MemberTableQueryDto) {
    const q = query.q?.trim();
    const status =
      query.status === 'ACTIVE' ||
      query.status === 'INVITED' ||
      query.status === 'SUSPENDED'
        ? query.status
        : undefined;
    const where: Prisma.UserWhereInput = {
      role: query.role ?? { in: STUDIO_ROLES },
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              {
                photographer: {
                  displayName: { contains: q, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };
    const sort = ['name', 'email', 'role', 'status', 'createdAt'].includes(
      query.sort ?? '',
    )
      ? query.sort!
      : 'createdAt';
    const order = query.sort ? query.order : 'desc';
    const [rows, total, groups] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: memberSelect,
        orderBy: [{ [sort]: order }, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.user.count({ where }),
      this.prisma.user.groupBy({
        by: ['role', 'status'],
        where: { role: { in: STUDIO_ROLES } },
        _count: { _all: true },
      }),
    ]);
    const activity = await this.activity(rows.map((row) => row.id));
    const count = (filter: (g: (typeof groups)[number]) => boolean) =>
      groups.filter(filter).reduce((sum, g) => sum + g._count._all, 0);
    return {
      rows: rows.map((row) => ({ ...row, ...activity.get(row.id) })),
      total,
      summary: {
        admins: count((g) => g.role === 'ADMIN' && g.status === 'ACTIVE'),
        photographers: count(
          (g) => g.role === 'PHOTOGRAPHER' && g.status === 'ACTIVE',
        ),
        invited: count((g) => g.status === 'INVITED'),
        suspended: count((g) => g.status === 'SUSPENDED'),
      },
    };
  }

  async get(id: string) {
    const member = await this.find(id);
    const now = new Date();
    const [sessions, invite, events, openBookings] = await Promise.all([
      this.prisma.authSession.findMany({
        where: { userId: id, revokedAt: null, expiresAt: { gt: now } },
        select: {
          id: true,
          userAgent: true,
          ipAddress: true,
          createdAt: true,
          updatedAt: true,
          expiresAt: true,
        },
        orderBy: { updatedAt: 'desc' },
      }),
      member.status === 'INVITED'
        ? this.prisma.authToken.findFirst({
            where: { userId: id, purpose: 'STAFF_INVITE', usedAt: null },
            select: { createdAt: true, expiresAt: true },
            orderBy: { createdAt: 'desc' },
          })
        : null,
      this.prisma.memberAuditEvent.findMany({
        where: { targetId: id },
        include: { actor: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      member.photographer
        ? this.prisma.shootBooking.count({
            where: {
              photographerId: member.photographer.id,
              status: { in: OPEN_BOOKING_STATUSES },
            },
          })
        : 0,
    ]);
    const activity = await this.activity([id]);
    return {
      ...member,
      ...activity.get(id),
      sessions,
      invite: invite && { ...invite, expired: invite.expiresAt <= now },
      events,
      openBookings,
    };
  }

  async auditLog(limit = 50) {
    return this.prisma.memberAuditEvent.findMany({
      include: { actor: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }

  async invite(actor: AuthUser, dto: InviteMemberDto) {
    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing)
      throw new ConflictException(
        existing.role === 'CUSTOMER'
          ? 'Email này đang là tài khoản khách hàng.'
          : 'Email này đã là thành viên của studio.',
      );
    let userId: string;
    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          name,
          role: dto.role,
          status: 'INVITED',
          ...(dto.role === 'PHOTOGRAPHER'
            ? {
                photographer: {
                  create: { displayName: dto.displayName?.trim() || name },
                },
              }
            : {}),
        },
      });
      userId = user.id;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException('Email này đã được sử dụng.');
      throw error;
    }
    await this.auth.sendStaffInvite(userId, email, dto.role);
    await this.audit(actor, { id: userId, email, name }, 'INVITED', {
      detail: ROLE_LABEL[dto.role],
    });
    return this.get(userId);
  }

  async resendInvite(actor: AuthUser, id: string) {
    const member = await this.find(id);
    if (member.status !== 'INVITED')
      throw new BadRequestException('Thành viên đã nhận lời mời.');
    await this.auth.sendStaffInvite(
      member.id,
      member.email,
      member.role as MemberRole,
    );
    await this.audit(actor, member, 'INVITE_RESENT');
    return this.get(id);
  }

  async cancelInvite(actor: AuthUser, id: string): Promise<{ ok: true }> {
    const member = await this.find(id);
    if (member.status !== 'INVITED')
      throw new BadRequestException(
        'Chỉ huỷ được lời mời chưa được chấp nhận.',
      );
    try {
      await this.prisma.$transaction(async (tx) => {
        if (member.photographer)
          await tx.photographerProfile.delete({
            where: { id: member.photographer.id },
          });
        await tx.user.delete({ where: { id } });
      });
    } catch (error) {
      if (isForeignKeyViolation(error))
        throw new ConflictException(
          'Thành viên đã có dữ liệu liên quan, hãy khoá tài khoản thay vì huỷ lời mời.',
        );
      throw error;
    }
    await this.audit(actor, { ...member, id: null }, 'INVITE_CANCELLED');
    return { ok: true };
  }

  async changeRole(actor: AuthUser, id: string, dto: ChangeMemberRoleDto) {
    const member = await this.find(id);
    if (member.id === actor.id)
      throw new ForbiddenException('Bạn không thể tự đổi vai trò của mình.');
    if (member.role === dto.role)
      throw new BadRequestException('Thành viên đã có vai trò này.');
    if (member.role === 'ADMIN') await this.assertAnotherAdmin(member.id);
    if (member.role === 'PHOTOGRAPHER' && member.photographer) {
      const open = await this.prisma.shootBooking.count({
        where: {
          photographerId: member.photographer.id,
          status: { in: OPEN_BOOKING_STATUSES },
        },
      });
      if (open)
        throw new ConflictException(
          `Nhiếp ảnh gia đang phụ trách ${open} lịch chụp chưa hoàn tất. Hãy chuyển các lịch này cho người khác trước.`,
        );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { role: dto.role } });
      if (dto.role === 'PHOTOGRAPHER' && !member.photographer)
        await tx.photographerProfile.create({
          data: { userId: id, displayName: member.name },
        });
      // Former photographers keep their portfolio but stop taking bookings.
      if (dto.role === 'ADMIN' && member.photographer)
        await tx.photographerProfile.update({
          where: { id: member.photographer.id },
          data: { isAvailable: false },
        });
    });
    await this.audit(actor, member, 'ROLE_CHANGED', {
      detail: joinDetail(
        `${ROLE_LABEL[member.role as MemberRole]} → ${ROLE_LABEL[dto.role]}`,
        dto.reason,
      ),
    });
    return this.get(id);
  }

  async setStatus(actor: AuthUser, id: string, dto: SetMemberStatusDto) {
    const member = await this.find(id);
    if (member.id === actor.id)
      throw new ForbiddenException('Bạn không thể tự khoá tài khoản của mình.');
    if (member.status === 'INVITED')
      throw new BadRequestException(
        'Thành viên chưa nhận lời mời; hãy huỷ lời mời nếu không cần nữa.',
      );
    if (member.status === dto.status)
      throw new BadRequestException('Trạng thái không thay đổi.');
    if (dto.status === 'SUSPENDED' && member.role === 'ADMIN')
      await this.assertAnotherAdmin(member.id);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status: dto.status } });
      if (dto.status === 'SUSPENDED')
        await tx.authSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
    });
    await this.audit(
      actor,
      member,
      dto.status === 'SUSPENDED' ? 'SUSPENDED' : 'REACTIVATED',
      { detail: dto.reason?.trim() || null },
    );
    return this.get(id);
  }

  async revokeSessions(
    actor: AuthUser,
    id: string,
    dto: RevokeMemberSessionsDto,
  ) {
    const member = await this.find(id);
    if (member.id === actor.id)
      throw new ForbiddenException(
        'Hãy quản lý phiên đăng nhập của bạn trong trang tài khoản.',
      );
    const result = await this.prisma.authSession.updateMany({
      where: {
        userId: id,
        revokedAt: null,
        ...(dto.sessionId ? { id: dto.sessionId } : {}),
      },
      data: { revokedAt: new Date() },
    });
    if (dto.sessionId && !result.count)
      throw new NotFoundException('Không tìm thấy phiên đăng nhập.');
    if (result.count)
      await this.audit(actor, member, 'SESSIONS_REVOKED', {
        detail: dto.sessionId ? '1 phiên' : `${result.count} phiên`,
      });
    return this.get(id);
  }

  private async find(id: string): Promise<MemberRow> {
    const member = await this.prisma.user.findFirst({
      where: { id, role: { in: STUDIO_ROLES } },
      select: memberSelect,
    });
    if (!member) throw new NotFoundException('Không tìm thấy thành viên.');
    return member;
  }

  /** The studio must always keep at least one admin who can sign in. */
  private async assertAnotherAdmin(excludeId: string) {
    const others = await this.prisma.user.count({
      where: { role: 'ADMIN', status: 'ACTIVE', id: { not: excludeId } },
    });
    if (!others)
      throw new ConflictException(
        'Studio cần ít nhất một quản trị viên đang hoạt động.',
      );
  }

  /** Last sign-in activity and live session count per member. */
  private async activity(ids: string[]) {
    const map = new Map<
      string,
      { lastActiveAt: Date | null; activeSessions: number }
    >();
    if (!ids.length) return map;
    const now = new Date();
    const [latest, live] = await Promise.all([
      this.prisma.authSession.groupBy({
        by: ['userId'],
        where: { userId: { in: ids } },
        _max: { updatedAt: true },
      }),
      this.prisma.authSession.groupBy({
        by: ['userId'],
        where: { userId: { in: ids }, revokedAt: null, expiresAt: { gt: now } },
        _count: { _all: true },
      }),
    ]);
    for (const id of ids)
      map.set(id, {
        lastActiveAt:
          latest.find((row) => row.userId === id)?._max.updatedAt ?? null,
        activeSessions: live.find((row) => row.userId === id)?._count._all ?? 0,
      });
    return map;
  }

  private audit(
    actor: AuthUser,
    target: { id: string | null; email: string; name: string },
    action: MemberAuditAction,
    options: { detail?: string | null } = {},
  ) {
    return this.prisma.memberAuditEvent.create({
      data: {
        actorId: actor.id,
        targetId: target.id,
        targetEmail: target.email,
        targetName: target.name,
        action,
        detail: options.detail ?? null,
      },
    });
  }
}

function joinDetail(main: string, reason?: string) {
  const note = reason?.trim();
  return note ? `${main} · ${note}` : main;
}

function prismaCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error
    ? (error as { code: unknown }).code
    : undefined;
}

const isUniqueViolation = (error: unknown) => prismaCode(error) === 'P2002';
const isForeignKeyViolation = (error: unknown) =>
  prismaCode(error) === 'P2003' || prismaCode(error) === 'P2014';
