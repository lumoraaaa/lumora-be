import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../config/app.config.js';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { NotificationType } from '../../generated/prisma/enums.js';
import { MailService } from '../auth/mail.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import type { NotificationQueryDto } from './notifications.dto.js';

export type Audience = 'PHOTOGRAPHER' | 'ADMIN' | 'CUSTOMER';

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body: string;
  bookingId?: string;
  /** Path for each audience; the recipient's role decides which one is used. */
  links?: Partial<Record<Audience, string>>;
  /** Users to notify, grouped by the role they act in for this event. */
  recipients: Partial<Record<Audience, string[]>>;
  /** Also email recipients (key events only). */
  email?: boolean;
  /** Skip the actor so people are not notified about their own action. */
  exceptUserId?: string;
}

export function bookingLinks(bookingId: string) {
  return {
    PHOTOGRAPHER: `/staff/bookings/${bookingId}`,
    ADMIN: `/admin/bookings/${bookingId}`,
    CUSTOMER: `/account/bookings/${bookingId}`,
  } satisfies Record<Audience, string>;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(appConfig.KEY) private readonly app: ConfigType<typeof appConfig>,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async adminIds() {
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN', status: 'ACTIVE' },
      select: { id: true },
    });
    return admins.map((admin) => admin.id);
  }

  /** People involved in a booking, used to address booking events. */
  async bookingAudience(bookingId: string) {
    const booking = await this.prisma.shootBooking.findUnique({
      where: { id: bookingId },
      select: {
        customerId: true,
        photographer: { select: { userId: true } },
      },
    });
    if (!booking) return { PHOTOGRAPHER: [], CUSTOMER: [], ADMIN: [] };
    return {
      PHOTOGRAPHER: [booking.photographer.userId],
      CUSTOMER: booking.customerId ? [booking.customerId] : [],
      ADMIN: await this.adminIds(),
    };
  }

  /**
   * Records in-app notifications and, for key events, sends email. Call it after
   * the business transaction commits; a failed email never fails the request.
   */
  async notify(input: NotifyInput) {
    const seen = new Set<string>();
    const rows: {
      userId: string;
      type: NotificationType;
      title: string;
      body: string;
      link: string | null;
      bookingId: string | null;
    }[] = [];
    for (const audience of ['PHOTOGRAPHER', 'CUSTOMER', 'ADMIN'] as const) {
      for (const userId of input.recipients[audience] ?? []) {
        if (userId === input.exceptUserId || seen.has(userId)) continue;
        seen.add(userId);
        rows.push({
          userId,
          type: input.type,
          title: input.title,
          body: input.body,
          link: input.links?.[audience] ?? null,
          bookingId: input.bookingId ?? null,
        });
      }
    }
    if (!rows.length) return;
    try {
      await this.prisma.notification.createMany({ data: rows });
    } catch (error) {
      this.logger.error('Unable to store notifications', error);
      return;
    }
    if (!input.email) return;
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: rows.map((row) => row.userId) },
        status: 'ACTIVE',
        emailNotifications: true,
      },
      select: { id: true, email: true },
    });
    const base = this.app.APP_PUBLIC_URL.replace(/\/$/, '');
    for (const user of users) {
      const row = rows.find((entry) => entry.userId === user.id);
      const text = row?.link
        ? `${input.body}\n\nXem chi tiết: ${base}${row.link}`
        : input.body;
      void this.mail
        .send(user.email, `[Lumora] ${input.title}`, text)
        .catch((error: unknown) =>
          this.logger.warn(
            `Unable to email notification to ${user.id}: ${String(error)}`,
          ),
        );
    }
  }

  async list(user: AuthUser, query: NotificationQueryDto) {
    const where = {
      userId: user.id,
      ...(query.unread ? { readAt: null } : {}),
    };
    const [rows, total, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
        select: {
          id: true,
          type: true,
          title: true,
          body: true,
          link: true,
          bookingId: true,
          readAt: true,
          createdAt: true,
        },
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { userId: user.id, readAt: null },
      }),
    ]);
    return { rows, total, unread };
  }

  async unreadCount(user: AuthUser) {
    return {
      unread: await this.prisma.notification.count({
        where: { userId: user.id, readAt: null },
      }),
    };
  }

  async markRead(user: AuthUser, id: string) {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (!result.count) {
      const exists = await this.prisma.notification.count({
        where: { id, userId: user.id },
      });
      if (!exists) throw new NotFoundException('Không tìm thấy thông báo.');
    }
    return this.unreadCount(user);
  }

  async markAllRead(user: AuthUser) {
    await this.prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { unread: 0 };
  }
}
