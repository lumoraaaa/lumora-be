import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  CreateReviewDto,
  CreateTicketDto,
  ModerateReviewDto,
  PageQueryDto,
  ReviewQueryDto,
  SupportQueryDto,
  TicketMessageDto,
  UpdateTicketDto,
} from './aftercare.dto.js';

const reviewRelations = {
  booking: {
    select: { id: true, code: true, packageNameSnapshot: true, startAt: true },
  },
  customer: { select: { id: true, name: true, email: true } },
} as const;

@Injectable()
export class AftercareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async customerReviews(user: AuthUser, query: ReviewQueryDto) {
    const where: Prisma.BookingReviewWhereInput = {
      customerId: user.id,
      ...(query.bookingId ? { bookingId: query.bookingId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.bookingReview.findMany({
        where,
        include: { booking: reviewRelations.booking },
        orderBy:
          query.sort === 'rating'
            ? { rating: query.order }
            : { createdAt: query.sort ? query.order : 'desc' },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.bookingReview.count({ where }),
    ]);
    return { rows, total };
  }

  async createReview(user: AuthUser, dto: CreateReviewDto) {
    if (dto.body.trim().length < 10)
      throw new BadRequestException('Nội dung đánh giá cần ít nhất 10 ký tự.');
    const booking = await this.prisma.shootBooking.findFirst({
      where: { id: dto.bookingId, customerId: user.id },
      select: { id: true, code: true, status: true },
    });
    if (!booking) throw new NotFoundException('Không tìm thấy buổi chụp.');
    if (booking.status !== 'COMPLETED')
      throw new BadRequestException('Chỉ đánh giá sau khi buổi chụp hoàn tất.');
    let review;
    try {
      review = await this.prisma.bookingReview.create({
        data: {
          bookingId: booking.id,
          customerId: user.id,
          rating: dto.rating,
          title: dto.title?.trim() || null,
          body: dto.body.trim(),
          events: { create: { actorId: user.id, action: 'SUBMITTED' } },
        },
        include: { booking: reviewRelations.booking },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Buổi chụp này đã có đánh giá.');
      throw error;
    }
    await this.notifications.notify({
      type: 'REVIEW_SUBMITTED',
      title: 'Có đánh giá mới cần duyệt',
      body: `Khách vừa đánh giá buổi chụp ${booking.code ?? ''}.`,
      links: { ADMIN: `/admin/reviews/${review.id}` },
      recipients: { ADMIN: await this.notifications.adminIds() },
      bookingId: booking.id,
    });
    return review;
  }

  async adminReviews(query: ReviewQueryDto) {
    const text = query.q?.trim();
    const where: Prisma.BookingReviewWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(text
        ? {
            OR: [
              { booking: { code: { contains: text, mode: 'insensitive' } } },
              { customer: { name: { contains: text, mode: 'insensitive' } } },
              { body: { contains: text, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.bookingReview.findMany({
        where,
        include: reviewRelations,
        orderBy:
          query.sort === 'rating'
            ? { rating: query.order }
            : { createdAt: query.sort ? query.order : 'desc' },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.bookingReview.count({ where }),
    ]);
    return { rows, total };
  }

  async adminReview(id: string) {
    const review = await this.prisma.bookingReview.findUnique({
      where: { id },
      include: {
        ...reviewRelations,
        events: {
          include: { actor: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!review) throw new NotFoundException('Không tìm thấy đánh giá.');
    return review;
  }

  async moderateReview(user: AuthUser, id: string, dto: ModerateReviewDto) {
    if (dto.status === 'PENDING')
      throw new BadRequestException('Hãy chọn duyệt hoặc từ chối.');
    if (dto.status === 'REJECTED' && !dto.adminResponse?.trim())
      throw new BadRequestException('Cần nêu lý do từ chối đánh giá.');
    const existing = await this.adminReview(id);
    const response = dto.adminResponse?.trim() || null;
    const review = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.bookingReview.update({
        where: { id },
        data: {
          status: dto.status,
          adminResponse: response,
          reviewedById: user.id,
          reviewedAt: new Date(),
        },
        include: reviewRelations,
      });
      await tx.bookingReviewEvent.create({
        data: {
          reviewId: id,
          actorId: user.id,
          action:
            existing.status === dto.status ? 'RESPONSE_UPDATED' : dto.status,
          detail: response,
        },
      });
      return updated;
    });
    await this.notifications.notify({
      type: 'REVIEW_MODERATED',
      title:
        dto.status === 'APPROVED'
          ? 'Đánh giá đã được duyệt'
          : 'Thông tin về đánh giá',
      body:
        response ||
        `Đánh giá cho buổi chụp ${review.booking.code ?? ''} đã được cập nhật.`,
      links: { CUSTOMER: `/account/bookings/${review.bookingId}` },
      recipients: { CUSTOMER: [review.customerId] },
      bookingId: review.bookingId,
    });
    return review;
  }

  async publicReviews(query: PageQueryDto) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.bookingReview.findMany({
        where: { status: 'APPROVED' },
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          adminResponse: true,
          createdAt: true,
          customer: { select: { name: true } },
          booking: { select: { packageNameSnapshot: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.bookingReview.count({ where: { status: 'APPROVED' } }),
    ]);
    return {
      rows: rows.map((review) => ({
        ...review,
        customer: {
          name: review.customer.name.trim().split(/\s+/).at(-1) || 'Khách hàng',
        },
      })),
      total,
    };
  }

  async customerTickets(user: AuthUser, query: SupportQueryDto) {
    return this.ticketList({ customerId: user.id }, query, false);
  }

  async adminTickets(query: SupportQueryDto) {
    return this.ticketList({}, query, true);
  }

  private async ticketList(
    scope: Prisma.SupportTicketWhereInput,
    query: SupportQueryDto,
    admin: boolean,
  ) {
    const text = query.q?.trim();
    const where: Prisma.SupportTicketWhereInput = {
      ...scope,
      ...(query.status ? { status: query.status } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(text
        ? {
            OR: [
              { code: { contains: text, mode: 'insensitive' } },
              { subject: { contains: text, mode: 'insensitive' } },
              ...(admin
                ? [
                    {
                      customer: {
                        name: { contains: text, mode: 'insensitive' as const },
                      },
                    },
                  ]
                : []),
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.supportTicket.findMany({
        where,
        include: {
          booking: { select: { id: true, code: true } },
          ...(admin
            ? { customer: { select: { id: true, name: true, email: true } } }
            : {}),
          _count: { select: { messages: true } },
        },
        orderBy:
          query.sort === 'createdAt'
            ? { createdAt: query.order }
            : { updatedAt: query.sort ? query.order : 'desc' },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.supportTicket.count({ where }),
    ]);
    return { rows, total };
  }

  async createTicket(user: AuthUser, dto: CreateTicketDto) {
    if (dto.subject.trim().length < 4 || dto.body.trim().length < 10)
      throw new BadRequestException('Tiêu đề hoặc nội dung yêu cầu quá ngắn.');
    if (dto.bookingId) {
      const owned = await this.prisma.shootBooking.findFirst({
        where: { id: dto.bookingId, customerId: user.id },
        select: { id: true },
      });
      if (!owned)
        throw new NotFoundException('Không tìm thấy buổi chụp của bạn.');
    }
    const ticket = await this.prisma.supportTicket.create({
      data: {
        code: `HT-${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`,
        customerId: user.id,
        bookingId: dto.bookingId ?? null,
        subject: dto.subject.trim(),
        category: dto.category,
        messages: { create: { authorId: user.id, body: dto.body.trim() } },
        events: { create: { actorId: user.id, action: 'CREATED' } },
      },
    });
    await this.notifications.notify({
      type: 'SUPPORT_CREATED',
      title: 'Có yêu cầu hỗ trợ mới',
      body: `${ticket.code}: ${ticket.subject}`,
      links: { ADMIN: `/admin/support/${ticket.id}` },
      recipients: { ADMIN: await this.notifications.adminIds() },
      bookingId: ticket.bookingId ?? undefined,
    });
    return this.customerTicket(user, ticket.id);
  }

  async customerTicket(user: AuthUser, id: string) {
    const ticket = await this.prisma.supportTicket.findFirst({
      where: { id, customerId: user.id },
      include: {
        booking: { select: { id: true, code: true } },
        messages: {
          where: { internal: false },
          include: { author: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!ticket) throw new NotFoundException('Không tìm thấy yêu cầu hỗ trợ.');
    return ticket;
  }

  async adminTicket(id: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, name: true, email: true } },
        booking: { select: { id: true, code: true } },
        messages: {
          include: { author: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
        events: {
          include: { actor: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!ticket) throw new NotFoundException('Không tìm thấy yêu cầu hỗ trợ.');
    return ticket;
  }

  async addMessage(user: AuthUser, id: string, dto: TicketMessageDto) {
    if (dto.body.trim().length < 2)
      throw new BadRequestException('Nội dung phản hồi quá ngắn.');
    const admin = user.role === 'ADMIN';
    const ticket = admin
      ? await this.adminTicket(id)
      : await this.customerTicket(user, id);
    if (ticket.status === 'CLOSED')
      throw new BadRequestException(
        'Yêu cầu đã đóng. Vui lòng mở yêu cầu mới.',
      );
    if (!admin && dto.internal)
      throw new BadRequestException('Khách hàng không thể gửi ghi chú nội bộ.');
    const internal = admin && dto.internal === true;
    await this.prisma.$transaction(async (tx) => {
      await tx.supportMessage.create({
        data: {
          ticketId: id,
          authorId: user.id,
          body: dto.body.trim(),
          internal,
        },
      });
      if (!admin && ticket.status === 'RESOLVED') {
        await tx.supportTicket.update({
          where: { id },
          data: { status: 'OPEN', closedAt: null },
        });
        await tx.supportTicketEvent.create({
          data: {
            ticketId: id,
            actorId: user.id,
            action: 'REOPENED',
            detail: 'Khách hàng phản hồi',
          },
        });
      } else {
        await tx.supportTicket.update({
          where: { id },
          data: { updatedAt: new Date() },
        });
      }
    });
    if (!internal) {
      await this.notifications.notify({
        type: 'SUPPORT_REPLIED',
        title: admin
          ? 'Lumora đã phản hồi yêu cầu hỗ trợ'
          : 'Khách hàng đã phản hồi hỗ trợ',
        body: `${ticket.code}: ${ticket.subject}`,
        links: admin
          ? { CUSTOMER: `/account/support/${id}` }
          : { ADMIN: `/admin/support/${id}` },
        recipients: admin
          ? { CUSTOMER: [ticket.customerId] }
          : { ADMIN: await this.notifications.adminIds() },
        bookingId: ticket.bookingId ?? undefined,
      });
    }
    return admin ? this.adminTicket(id) : this.customerTicket(user, id);
  }

  async updateTicket(user: AuthUser, id: string, dto: UpdateTicketDto) {
    const current = await this.adminTicket(id);
    if (!dto.status && !dto.category)
      throw new BadRequestException('Chưa có thay đổi nào.');
    if (
      dto.status === current.status &&
      (!dto.category || dto.category === current.category)
    )
      return current;
    await this.prisma.$transaction(async (tx) => {
      await tx.supportTicket.update({
        where: { id },
        data: {
          ...(dto.status
            ? {
                status: dto.status,
                closedAt: dto.status === 'CLOSED' ? new Date() : null,
              }
            : {}),
          ...(dto.category ? { category: dto.category } : {}),
        },
      });
      if (dto.status && dto.status !== current.status)
        await tx.supportTicketEvent.create({
          data: {
            ticketId: id,
            actorId: user.id,
            action: 'STATUS_CHANGED',
            detail: `${current.status} → ${dto.status}`,
          },
        });
      if (dto.category && dto.category !== current.category)
        await tx.supportTicketEvent.create({
          data: {
            ticketId: id,
            actorId: user.id,
            action: 'CATEGORY_CHANGED',
            detail: `${current.category} → ${dto.category}`,
          },
        });
    });
    if (dto.status && dto.status !== current.status)
      await this.notifications.notify({
        type: 'SUPPORT_UPDATED',
        title: 'Yêu cầu hỗ trợ đã cập nhật',
        body: `${current.code}: trạng thái ${dto.status}.`,
        links: { CUSTOMER: `/account/support/${id}` },
        recipients: { CUSTOMER: [current.customerId] },
        bookingId: current.bookingId ?? undefined,
      });
    return this.adminTicket(id);
  }
}
