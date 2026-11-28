import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { ShootStatus } from '../../generated/prisma/enums.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  type Audience,
  bookingLinks,
  NotificationsService,
} from '../notifications/notifications.service.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import {
  photographerVisibleStatuses,
  productionStatuses,
  ShootsService,
} from '../shoots/shoots.service.js';
import { DEFAULT_CHECKLIST } from './checklist-template.js';
import type {
  CreateChecklistItemDto,
  CustomerAlbumQueryDto,
  CreateMessageDto,
  SubmitSelectionDto,
  UpdateBriefDto,
  UpdateChecklistItemDto,
} from './workspace.dto.js';

const closedStatuses: ShootStatus[] = ['CANCELLED', 'EXPIRED'];
const previewVisibleStatuses: ShootStatus[] = [
  'PHOTO_SELECTION',
  'EDITING',
  'DELIVERED',
  'COMPLETED',
];

const accessSelect = {
  id: true,
  code: true,
  status: true,
  customerId: true,
  customerName: true,
  customerEmail: true,
  location: true,
  note: true,
  startAt: true,
  endAt: true,
  brief: true,
  deliveryDueAt: true,
  deliveryDaysSnapshot: true,
  deliveredAt: true,
  selectionSubmittedAt: true,
  selectionNote: true,
  customerApprovedAt: true,
  editedPhotoSnapshotCount: true,
  deliveredPhotoSnapshotCount: true,
  packageNameSnapshot: true,
  package: { select: { name: true } },
  photographer: { select: { id: true, userId: true, displayName: true } },
} as const;

@Injectable()
export class WorkspaceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkspaceService.name);
  private reminderTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PortfolioStorageService,
    private readonly notifications: NotificationsService,
    private readonly shoots: ShootsService,
  ) {}

  onModuleInit() {
    this.reminderTimer = setInterval(
      () => {
        void this.sendDeadlineReminders().catch((error: unknown) =>
          this.logger.error('Unable to send deadline reminders', error),
        );
      },
      15 * 60 * 1000,
    );
    this.reminderTimer.unref();
  }

  onModuleDestroy() {
    if (this.reminderTimer) clearInterval(this.reminderTimer);
  }

  /**
   * Loads a booking for a workspace request and decides the caller's role in
   * it. Anything the caller may not see is reported as not found.
   */
  async access(user: AuthUser, bookingId: string) {
    const booking = await this.prisma.shootBooking.findUnique({
      where: { id: bookingId },
      select: accessSelect,
    });
    let as: Audience | null = null;
    if (booking && user.role === 'ADMIN') as = 'ADMIN';
    else if (
      booking &&
      user.role === 'PHOTOGRAPHER' &&
      booking.photographer.userId === user.id &&
      (booking.customerId === null ||
        photographerVisibleStatuses.includes(booking.status))
    )
      as = 'PHOTOGRAPHER';
    else if (
      booking &&
      user.role === 'CUSTOMER' &&
      booking.customerId === user.id
    )
      as = 'CUSTOMER';
    if (!booking || !as)
      throw new NotFoundException('Không tìm thấy buổi chụp.');
    return { booking, as };
  }

  private requireStaff(as: Audience) {
    if (as === 'CUSTOMER') throw new ForbiddenException();
  }

  private label(booking: {
    code: string | null;
    customerName: string;
    startAt: Date;
  }) {
    const date = new Date(booking.startAt.getTime() + 7 * 3600000)
      .toISOString()
      .slice(0, 10)
      .split('-')
      .reverse()
      .join('/');
    return `${booking.code ? `${booking.code} · ` : ''}${booking.customerName} (${date})`;
  }

  async overview(user: AuthUser, bookingId: string) {
    const { booking, as } = await this.access(user, bookingId);
    const [photos, checklist, messages] = await Promise.all([
      this.prisma.shootPhoto.findMany({
        where: { bookingId, status: 'READY' },
        select: {
          kind: true,
          selected: true,
          revisionNote: true,
          revisionDoneAt: true,
        },
      }),
      as === 'CUSTOMER'
        ? Promise.resolve([])
        : this.prisma.shootChecklistItem.findMany({
            where: { bookingId },
            select: { isDone: true },
          }),
      this.prisma.shootMessage.count({
        where: { bookingId, ...(as === 'CUSTOMER' ? { internal: false } : {}) },
      }),
    ]);
    const previews = photos.filter((photo) => photo.kind === 'PREVIEW');
    const finals = photos.filter((photo) => photo.kind === 'FINAL');
    const status = booking.status;
    const openRevisions = finals.filter(
      (photo) => photo.revisionNote && !photo.revisionDoneAt,
    ).length;
    const canSelect =
      status === 'PHOTO_SELECTION' &&
      (as === 'ADMIN' || (as === 'CUSTOMER' && booking.customerId !== null));
    return {
      id: booking.id,
      code: booking.code,
      status,
      viewerRole: as,
      customerName: booking.customerName,
      ...(as === 'CUSTOMER' ? {} : { customerEmail: booking.customerEmail }),
      location: booking.location,
      note: booking.note,
      startAt: booking.startAt,
      endAt: booking.endAt,
      brief: booking.brief,
      packageName: booking.packageNameSnapshot ?? booking.package?.name ?? null,
      photographer: {
        id: booking.photographer.id,
        displayName: booking.photographer.displayName,
      },
      deliveryDueAt: booking.deliveryDueAt,
      deliveryDays: booking.deliveryDaysSnapshot,
      deliveredAt: booking.deliveredAt,
      selectionSubmittedAt: booking.selectionSubmittedAt,
      selectionNote: booking.selectionNote,
      customerApprovedAt: booking.customerApprovedAt,
      selectionLimit: booking.editedPhotoSnapshotCount,
      deliveredPhotoCount: booking.deliveredPhotoSnapshotCount,
      counts: {
        previews: previews.length,
        selected: previews.filter((photo) => photo.selected).length,
        finals: finals.length,
        openRevisions,
        checklistTotal: checklist.length,
        checklistDone: checklist.filter((item) => item.isDone).length,
        messages,
      },
      permissions: {
        editBrief: as !== 'CUSTOMER' && !closedStatuses.includes(status),
        manageChecklist: as !== 'CUSTOMER',
        viewActivity: as !== 'CUSTOMER',
        internalMessages: as !== 'CUSTOMER',
        sendMessage: !closedStatuses.includes(status),
        selectPhotos: canSelect,
        requestRevision:
          (as === 'CUSTOMER' || as === 'ADMIN') && status === 'DELIVERED',
        approveDelivery:
          (as === 'CUSTOMER' || as === 'ADMIN') &&
          status === 'DELIVERED' &&
          openRevisions === 0,
      },
    };
  }

  async updateBrief(user: AuthUser, bookingId: string, dto: UpdateBriefDto) {
    const { booking, as } = await this.access(user, bookingId);
    this.requireStaff(as);
    if (closedStatuses.includes(booking.status))
      throw new BadRequestException('Buổi chụp đã đóng.');
    const brief = dto.brief.trim() || null;
    await this.prisma.$transaction([
      this.prisma.shootBooking.update({
        where: { id: bookingId },
        data: { brief },
      }),
      this.prisma.shootActivity.create({
        data: {
          bookingId,
          actorId: user.id,
          type: 'BRIEF_UPDATED',
          message: 'Đã cập nhật brief buổi chụp',
        },
      }),
    ]);
    return { brief };
  }

  // ---- Checklist ---------------------------------------------------------

  async checklist(user: AuthUser, bookingId: string) {
    const { as } = await this.access(user, bookingId);
    this.requireStaff(as);
    return this.prisma.shootChecklistItem.findMany({
      where: { bookingId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async applyChecklistTemplate(user: AuthUser, bookingId: string) {
    const { as } = await this.access(user, bookingId);
    this.requireStaff(as);
    const existing = await this.prisma.shootChecklistItem.count({
      where: { bookingId },
    });
    if (existing) throw new BadRequestException('Checklist đã có công việc.');
    await this.prisma.shootChecklistItem.createMany({
      data: DEFAULT_CHECKLIST.map((item) => ({ ...item, bookingId })),
    });
    return this.checklist(user, bookingId);
  }

  async addChecklistItem(
    user: AuthUser,
    bookingId: string,
    dto: CreateChecklistItemDto,
  ) {
    const { as } = await this.access(user, bookingId);
    this.requireStaff(as);
    const last = await this.prisma.shootChecklistItem.aggregate({
      where: { bookingId },
      _max: { sortOrder: true },
      _count: true,
    });
    if (last._count >= 60)
      throw new BadRequestException('Checklist tối đa 60 công việc.');
    await this.prisma.shootChecklistItem.create({
      data: {
        bookingId,
        title: dto.title.trim(),
        stage: dto.stage ?? 'PREPARE',
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    return this.checklist(user, bookingId);
  }

  async updateChecklistItem(
    user: AuthUser,
    bookingId: string,
    itemId: string,
    dto: UpdateChecklistItemDto,
  ) {
    const { as } = await this.access(user, bookingId);
    this.requireStaff(as);
    const item = await this.prisma.shootChecklistItem.findFirst({
      where: { id: itemId, bookingId },
    });
    if (!item) throw new NotFoundException('Không tìm thấy công việc.');
    const completing = dto.isDone === true && !item.isDone;
    await this.prisma.$transaction(async (tx) => {
      await tx.shootChecklistItem.update({
        where: { id: itemId },
        data: {
          title: dto.title?.trim(),
          stage: dto.stage,
          ...(dto.isDone === undefined
            ? {}
            : dto.isDone
              ? item.isDone
                ? {}
                : { isDone: true, doneAt: new Date(), doneById: user.id }
              : { isDone: false, doneAt: null, doneById: null }),
        },
      });
      if (completing)
        await tx.shootActivity.create({
          data: {
            bookingId,
            actorId: user.id,
            type: 'CHECKLIST_DONE',
            message: `Hoàn thành: ${dto.title?.trim() ?? item.title}`,
          },
        });
    });
    return this.checklist(user, bookingId);
  }

  async removeChecklistItem(user: AuthUser, bookingId: string, itemId: string) {
    const { as } = await this.access(user, bookingId);
    this.requireStaff(as);
    const result = await this.prisma.shootChecklistItem.deleteMany({
      where: { id: itemId, bookingId },
    });
    if (!result.count) throw new NotFoundException('Không tìm thấy công việc.');
    return this.checklist(user, bookingId);
  }

  // ---- Messages ----------------------------------------------------------

  async messages(user: AuthUser, bookingId: string) {
    const { as } = await this.access(user, bookingId);
    const rows = await this.prisma.shootMessage.findMany({
      where: { bookingId, ...(as === 'CUSTOMER' ? { internal: false } : {}) },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: {
        id: true,
        body: true,
        internal: true,
        createdAt: true,
        author: { select: { id: true, name: true, role: true } },
      },
    });
    return rows.map((row) => ({
      ...row,
      mine: row.author.id === user.id,
      author: { name: row.author.name, role: row.author.role },
    }));
  }

  async postMessage(user: AuthUser, bookingId: string, dto: CreateMessageDto) {
    const { booking, as } = await this.access(user, bookingId);
    if (closedStatuses.includes(booking.status))
      throw new BadRequestException('Buổi chụp đã đóng, không thể nhắn tin.');
    const internal = dto.internal === true;
    if (internal && as === 'CUSTOMER') throw new ForbiddenException();
    const body = dto.body.trim();
    if (!body) throw new BadRequestException('Nội dung tin nhắn trống.');
    await this.prisma.shootMessage.create({
      data: { bookingId, authorId: user.id, body, internal },
    });
    await this.notifications.notify({
      type: 'NEW_MESSAGE',
      title: internal ? 'Ghi chú nội bộ mới' : 'Tin nhắn mới',
      body: `${user.name} · ${this.label(booking)}: ${body.slice(0, 160)}`,
      bookingId,
      links: bookingLinks(bookingId),
      recipients: {
        PHOTOGRAPHER: [booking.photographer.userId],
        CUSTOMER: !internal && booking.customerId ? [booking.customerId] : [],
        ADMIN: await this.notifications.adminIds(),
      },
      exceptUserId: user.id,
    });
    return this.messages(user, bookingId);
  }

  // ---- Activity ----------------------------------------------------------

  async activity(user: AuthUser, bookingId: string) {
    const { as } = await this.access(user, bookingId);
    this.requireStaff(as);
    const [activities, history] = await Promise.all([
      this.prisma.shootActivity.findMany({
        where: { bookingId },
        include: { actor: { select: { name: true, role: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.shootStatusHistory.findMany({
        where: { bookingId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);
    const actorIds = [
      ...new Set(history.map((row) => row.actorId).filter(Boolean)),
    ] as string[];
    const actors = new Map(
      (
        await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true, role: true },
        })
      ).map((actor) => [actor.id, actor]),
    );
    return [
      ...activities.map((row) => ({
        id: row.id,
        kind: 'ACTIVITY' as const,
        type: row.type as string,
        message: row.message,
        actor: row.actor,
        createdAt: row.createdAt,
      })),
      ...history.map((row) => {
        const actor = row.actorId ? actors.get(row.actorId) : undefined;
        return {
          id: row.id,
          kind: 'STATUS' as const,
          type: row.toStatus as string,
          fromStatus: row.fromStatus,
          message: row.reason ?? '',
          actor: actor ? { name: actor.name, role: actor.role } : null,
          createdAt: row.createdAt,
        };
      }),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  // ---- Photos, selection and delivery -------------------------------------

  async customerAlbums(user: AuthUser, query: CustomerAlbumQueryDto) {
    const where: Prisma.ShootBookingWhereInput = {
      customerId: user.id,
      status: {
        in: ['SHOT', 'PHOTO_SELECTION', 'EDITING', 'DELIVERED', 'COMPLETED'],
      },
      ...(query.q?.trim()
        ? {
            OR: [
              { code: { contains: query.q.trim(), mode: 'insensitive' } },
              {
                packageNameSnapshot: {
                  contains: query.q.trim(),
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };
    const [bookings, total] = await this.prisma.$transaction([
      this.prisma.shootBooking.findMany({
        where,
        select: {
          id: true,
          code: true,
          status: true,
          packageNameSnapshot: true,
          startAt: true,
          deliveredAt: true,
          selectionSubmittedAt: true,
          photographer: { select: { displayName: true } },
        },
        orderBy: { startAt: 'desc' },
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.shootBooking.count({ where }),
    ]);
    if (!bookings.length) return { rows: [], total };
    const photos = await this.prisma.shootPhoto.findMany({
      where: {
        bookingId: { in: bookings.map((booking) => booking.id) },
        status: 'READY',
      },
      select: { bookingId: true, kind: true, objectKey: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const editingIds = bookings
      .filter((booking) => booking.status === 'EDITING' && booking.deliveredAt)
      .map((booking) => booking.id);
    const revisionStarts = editingIds.length
      ? await this.prisma.shootStatusHistory.findMany({
          where: {
            bookingId: { in: editingIds },
            fromStatus: 'DELIVERED',
            toStatus: 'EDITING',
          },
          orderBy: { createdAt: 'desc' },
          select: { bookingId: true, createdAt: true },
        })
      : [];
    const latestRevision = new Map<string, Date>();
    for (const transition of revisionStarts) {
      if (!latestRevision.has(transition.bookingId))
        latestRevision.set(transition.bookingId, transition.createdAt);
    }
    const rows = await Promise.all(
      bookings.map(async (booking) => {
        const own = photos.filter((photo) => photo.bookingId === booking.id);
        const previews =
          booking.status === 'SHOT'
            ? []
            : own.filter((photo) => photo.kind === 'PREVIEW');
        const showFinals =
          ['DELIVERED', 'COMPLETED'].includes(booking.status) ||
          (booking.status === 'EDITING' && booking.deliveredAt !== null);
        const cutoff = latestRevision.get(booking.id);
        const finals = showFinals
          ? own.filter(
              (photo) =>
                photo.kind === 'FINAL' &&
                (!cutoff || photo.createdAt <= cutoff),
            )
          : [];
        const cover = finals[0] ?? previews[0];
        return {
          ...booking,
          previewCount: previews.length,
          finalCount: finals.length,
          coverUrl: cover ? await this.storage.viewUrl(cover.objectKey) : null,
        };
      }),
    );
    return { rows, total };
  }

  async downloadPhoto(user: AuthUser, bookingId: string, photoId: string) {
    const { as } = await this.access(user, bookingId);
    if (as !== 'CUSTOMER') throw new ForbiddenException();
    const visible = await this.photos(user, bookingId);
    if (
      !visible.some((photo) => photo.id === photoId && photo.kind === 'FINAL')
    )
      throw new NotFoundException('Ảnh thành phẩm chưa được bàn giao.');
    const photo = await this.prisma.shootPhoto.findUnique({
      where: { id: photoId },
      select: { objectKey: true, originalName: true },
    });
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    return {
      url: await this.storage.downloadUrl(photo.objectKey, photo.originalName),
      expiresInSeconds: 15 * 60,
    };
  }

  async photos(user: AuthUser, bookingId: string) {
    const { booking, as } = await this.access(user, bookingId);
    const showPreview =
      as !== 'CUSTOMER' || previewVisibleStatuses.includes(booking.status);
    const showFinal =
      as !== 'CUSTOMER' ||
      (booking.deliveredAt !== null &&
        ['EDITING', 'DELIVERED', 'COMPLETED'].includes(booking.status));
    const kinds = [
      ...(showPreview ? (['PREVIEW'] as const) : []),
      ...(showFinal ? (['FINAL'] as const) : []),
    ];
    if (!kinds.length) return [];
    const rows = await this.prisma.shootPhoto.findMany({
      where: { bookingId, status: 'READY', kind: { in: [...kinds] } },
      orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
    });
    // A customer only sees finals that existed at delivery time or were
    // re-delivered; finals uploaded during a revision round stay hidden until
    // the shoot is delivered again.
    const cutoff =
      as === 'CUSTOMER' && booking.status === 'EDITING'
        ? await this.prisma.shootStatusHistory.findFirst({
            where: { bookingId, toStatus: 'EDITING', fromStatus: 'DELIVERED' },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true },
          })
        : null;
    const visible = rows.filter(
      (photo) =>
        !cutoff ||
        photo.kind !== 'FINAL' ||
        photo.createdAt <= cutoff.createdAt,
    );
    return Promise.all(
      visible.map(async (photo) => ({
        id: photo.id,
        kind: photo.kind,
        originalName: photo.originalName,
        contentType: photo.contentType,
        sizeBytes: photo.sizeBytes,
        selected: photo.selected,
        revisionNote: photo.revisionNote,
        revisionRequestedAt: photo.revisionRequestedAt,
        revisionDoneAt: photo.revisionDoneAt,
        createdAt: photo.createdAt,
        url: await this.storage.viewUrl(photo.objectKey),
      })),
    );
  }

  async submitSelection(
    user: AuthUser,
    bookingId: string,
    dto: SubmitSelectionDto,
  ) {
    const { booking, as } = await this.access(user, bookingId);
    if (as === 'PHOTOGRAPHER')
      throw new ForbiddenException('Khách hàng hoặc quản trị viên chọn ảnh.');
    const ids = [...new Set(dto.photoIds)];
    const limit = booking.editedPhotoSnapshotCount;
    if (limit && ids.length > limit)
      throw new BadRequestException(
        `Gói chụp cho phép chọn tối đa ${limit} ảnh để hậu kỳ.`,
      );
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
      const current = await tx.shootBooking.findUniqueOrThrow({
        where: { id: bookingId },
        select: { status: true },
      });
      if (current.status !== 'PHOTO_SELECTION')
        throw new BadRequestException('Buổi chụp không ở giai đoạn chọn ảnh.');
      const valid = await tx.shootPhoto.count({
        where: {
          id: { in: ids },
          bookingId,
          kind: 'PREVIEW',
          status: 'READY',
        },
      });
      if (valid !== ids.length)
        throw new BadRequestException('Danh sách ảnh chọn không hợp lệ.');
      await tx.shootPhoto.updateMany({
        where: { bookingId, kind: 'PREVIEW' },
        data: { selected: false },
      });
      await tx.shootPhoto.updateMany({
        where: { id: { in: ids } },
        data: { selected: true },
      });
      await tx.shootBooking.update({
        where: { id: bookingId },
        data: {
          selectionSubmittedAt: new Date(),
          selectionNote: dto.note?.trim() || null,
        },
      });
      await tx.shootActivity.create({
        data: {
          bookingId,
          actorId: user.id,
          type: 'SELECTION_SUBMITTED',
          message: `${as === 'ADMIN' ? 'Quản trị viên' : 'Khách hàng'} đã chọn ${ids.length} ảnh để hậu kỳ`,
        },
      });
    });
    await this.notifications.notify({
      type: 'SELECTION_SUBMITTED',
      title: 'Khách đã chọn ảnh',
      body: `Buổi chụp ${this.label(booking)}: đã chọn ${ids.length} ảnh để hậu kỳ.${dto.note?.trim() ? ` Ghi chú: ${dto.note.trim()}` : ''}`,
      bookingId,
      links: bookingLinks(bookingId),
      recipients: {
        PHOTOGRAPHER: [booking.photographer.userId],
        ADMIN: as === 'ADMIN' ? [] : await this.notifications.adminIds(),
      },
      exceptUserId: user.id,
      email: true,
    });
    return this.overview(user, bookingId);
  }

  async requestRevision(
    user: AuthUser,
    bookingId: string,
    photoId: string,
    note: string,
  ) {
    const { as } = await this.access(user, bookingId);
    if (as === 'PHOTOGRAPHER') throw new ForbiddenException();
    await this.shoots.requestRevision(user, bookingId, photoId, note);
    return this.overview(user, bookingId);
  }

  async approveDelivery(user: AuthUser, bookingId: string) {
    const { booking, as } = await this.access(user, bookingId);
    if (as === 'PHOTOGRAPHER') throw new ForbiddenException();
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ShootBooking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
      const current = await tx.shootBooking.findUniqueOrThrow({
        where: { id: bookingId },
        select: { status: true },
      });
      if (current.status !== 'DELIVERED')
        throw new BadRequestException('Ảnh chưa được bàn giao.');
      const open = await tx.shootPhoto.count({
        where: {
          bookingId,
          revisionNote: { not: null },
          revisionDoneAt: null,
        },
      });
      if (open)
        throw new BadRequestException('Còn yêu cầu chỉnh sửa chưa xử lý.');
      await tx.shootBooking.update({
        where: { id: bookingId },
        data: { status: 'COMPLETED', customerApprovedAt: new Date() },
      });
      await tx.shootStatusHistory.create({
        data: {
          bookingId,
          actorId: user.id,
          fromStatus: 'DELIVERED',
          toStatus: 'COMPLETED',
          reason:
            as === 'CUSTOMER'
              ? 'Khách hàng xác nhận nhận ảnh'
              : 'Quản trị viên xác nhận hoàn tất',
        },
      });
      await tx.shootActivity.create({
        data: {
          bookingId,
          actorId: user.id,
          type: 'DELIVERY_APPROVED',
          message:
            as === 'CUSTOMER'
              ? 'Khách hàng đã duyệt ảnh bàn giao'
              : 'Quản trị viên đã xác nhận hoàn tất',
        },
      });
    });
    await this.notifications.notify({
      type: 'DELIVERY_APPROVED',
      title: 'Buổi chụp đã hoàn tất',
      body: `Ảnh bàn giao của buổi chụp ${this.label(booking)} đã được duyệt.`,
      bookingId,
      links: bookingLinks(bookingId),
      recipients: {
        PHOTOGRAPHER: [booking.photographer.userId],
        ADMIN: await this.notifications.adminIds(),
      },
      exceptUserId: user.id,
      email: true,
    });
    return this.overview(user, bookingId);
  }

  // ---- Deadline reminders -------------------------------------------------

  async sendDeadlineReminders(now = new Date()) {
    const soon = new Date(now.getTime() + 24 * 3600000);
    const select = {
      id: true,
      code: true,
      customerName: true,
      startAt: true,
      deliveryDueAt: true,
      photographer: { select: { userId: true } },
    } as const;
    const [dueSoon, overdue] = await Promise.all([
      this.prisma.shootBooking.findMany({
        where: {
          status: { in: productionStatuses },
          deliveryDueAt: { gte: now, lte: soon },
          dueSoonNotifiedAt: null,
        },
        select,
        take: 100,
      }),
      this.prisma.shootBooking.findMany({
        where: {
          status: { in: productionStatuses },
          deliveryDueAt: { lt: now },
          overdueNotifiedAt: null,
        },
        select,
        take: 100,
      }),
    ]);
    const admins =
      dueSoon.length || overdue.length
        ? await this.notifications.adminIds()
        : [];
    for (const [items, kind] of [
      [dueSoon, 'soon'],
      [overdue, 'overdue'],
    ] as const) {
      for (const item of items) {
        // Claim the reminder first so concurrent workers send it only once.
        const claimed = await this.prisma.shootBooking.updateMany({
          where: {
            id: item.id,
            ...(kind === 'soon'
              ? { dueSoonNotifiedAt: null }
              : { overdueNotifiedAt: null }),
          },
          data:
            kind === 'soon'
              ? { dueSoonNotifiedAt: now }
              : { overdueNotifiedAt: now },
        });
        if (!claimed.count) continue;
        const due = new Date(item.deliveryDueAt!.getTime() + 7 * 3600000)
          .toISOString()
          .slice(0, 16)
          .replace('T', ' ');
        await this.notifications.notify({
          type: kind === 'soon' ? 'DEADLINE_SOON' : 'DEADLINE_OVERDUE',
          title:
            kind === 'soon'
              ? 'Sắp đến hạn bàn giao'
              : 'Buổi chụp đã quá hạn bàn giao',
          body: `${this.label(item)} — hạn bàn giao ${due}.`,
          bookingId: item.id,
          links: bookingLinks(item.id),
          recipients: {
            PHOTOGRAPHER: [item.photographer.userId],
            ADMIN: kind === 'overdue' ? admins : [],
          },
          email: true,
        });
      }
    }
    return { dueSoon: dueSoon.length, overdue: overdue.length };
  }
}
