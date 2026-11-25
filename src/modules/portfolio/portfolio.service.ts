import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import type {
  CreatePortfolioDto,
  PortfolioQueryDto,
  StartPhotoUploadDto,
  UpdatePortfolioDto,
  UpdatePortfolioPhotoDto,
} from './portfolio.dto.js';
import { PortfolioStorageService } from './portfolio-storage.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

const photographerSelect = { id: true, displayName: true } as const;
const include = {
  photographer: { select: photographerSelect },
  photos: {
    orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }],
  },
} satisfies Prisma.PortfolioInclude;
const listInclude = {
  photographer: { select: photographerSelect },
  photos: {
    where: { status: 'READY' as const },
    orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }],
    take: 1,
  },
  _count: { select: { photos: { where: { status: 'READY' as const } } } },
} satisfies Prisma.PortfolioInclude;

@Injectable()
export class PortfolioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PortfolioStorageService,
    private readonly notifications: NotificationsService,
  ) {}

  /** A photographer's content change sends an approved or pending set back to draft. */
  private reopenData(user: AuthUser, status: string) {
    return user.role === 'PHOTOGRAPHER' &&
      (status === 'APPROVED' || status === 'PENDING_REVIEW')
      ? { status: 'DRAFT' as const, submittedAt: null }
      : {};
  }

  async submit(user: AuthUser, id: string) {
    if (user.role !== 'PHOTOGRAPHER') throw new ForbiddenException();
    const current = await this.requireManaged(user, id);
    if (!['DRAFT', 'REJECTED'].includes(current.status))
      throw new BadRequestException('Bộ ảnh đã được gửi duyệt hoặc đã duyệt.');
    if (!current.photos.some((photo) => photo.status === 'READY'))
      throw new BadRequestException(
        'Cần ít nhất một ảnh hợp lệ trước khi gửi duyệt.',
      );
    const item = await this.prisma.portfolio.update({
      where: { id },
      data: { status: 'PENDING_REVIEW', submittedAt: new Date() },
      include,
    });
    await this.notifications.notify({
      type: 'PORTFOLIO_SUBMITTED',
      title: 'Bộ ảnh chờ duyệt',
      body: `${item.photographer?.displayName ?? user.name} gửi duyệt bộ ảnh “${item.title}”.`,
      links: { ADMIN: `/admin/portfolio/${id}/edit` },
      recipients: { ADMIN: await this.notifications.adminIds() },
    });
    return this.present(item, true);
  }

  async withdraw(user: AuthUser, id: string) {
    if (user.role !== 'PHOTOGRAPHER') throw new ForbiddenException();
    const current = await this.requireManaged(user, id);
    if (current.status !== 'PENDING_REVIEW')
      throw new BadRequestException('Bộ ảnh không ở trạng thái chờ duyệt.');
    const item = await this.prisma.portfolio.update({
      where: { id },
      data: { status: 'DRAFT', submittedAt: null },
      include,
    });
    return this.present(item, true);
  }

  async setCover(user: AuthUser, id: string, photoId: string | null) {
    const current = await this.requireManaged(user, id);
    if (
      photoId &&
      !current.photos.some(
        (photo) => photo.id === photoId && photo.status === 'READY',
      )
    )
      throw new BadRequestException('Ảnh bìa phải là ảnh hợp lệ của bộ ảnh.');
    const item = await this.prisma.portfolio.update({
      where: { id },
      data: { coverPhotoId: photoId },
      include,
    });
    return this.present(item, true);
  }

  async reorderPhotos(user: AuthUser, id: string, photoIds: string[]) {
    const current = await this.requireManaged(user, id);
    const known = new Set(current.photos.map((photo) => photo.id));
    if (
      new Set(photoIds).size !== photoIds.length ||
      photoIds.length !== known.size ||
      photoIds.some((photoId) => !known.has(photoId))
    )
      throw new BadRequestException('Danh sách thứ tự ảnh không khớp.');
    await this.prisma.$transaction(
      photoIds.map((photoId, index) =>
        this.prisma.portfolioPhoto.update({
          where: { id: photoId },
          data: { sortOrder: index },
        }),
      ),
    );
    return this.managedDetail(user, id);
  }

  async publicList(query: PortfolioQueryDto) {
    return this.list(query, { status: 'APPROVED' }, false);
  }

  async publicDetail(slug: string) {
    const item = await this.prisma.portfolio.findFirst({
      where: { slug, status: 'APPROVED' },
      include,
    });
    if (!item) throw new NotFoundException('Không tìm thấy bộ ảnh.');
    return this.present(item, false);
  }

  async managedList(user: AuthUser, query: PortfolioQueryDto) {
    const owner = await this.ownerFilter(user);
    return this.list(
      query,
      { ...owner, ...(query.status ? { status: query.status } : {}) },
      true,
    );
  }

  async managedDetail(user: AuthUser, id: string) {
    const item = await this.requireManaged(user, id);
    return this.present(item, true);
  }

  async create(user: AuthUser, dto: CreatePortfolioDto) {
    const photographerId =
      user.role === 'ADMIN'
        ? (dto.photographerId ?? null)
        : await this.ownPhotographerId(user.id);
    if (photographerId) await this.requirePhotographer(photographerId);
    try {
      const item = await this.prisma.portfolio.create({
        data: {
          slug: dto.slug,
          title: dto.title,
          description: dto.description,
          sortOrder: dto.sortOrder,
          photographerId,
        },
        include,
      });
      return this.present(item, true);
    } catch (error) {
      this.slugConflict(error);
    }
  }

  async update(user: AuthUser, id: string, dto: UpdatePortfolioDto) {
    const current = await this.requireManaged(user, id);
    const photographerId =
      user.role === 'ADMIN' ? dto.photographerId : undefined;
    if (photographerId) await this.requirePhotographer(photographerId);
    try {
      const item = await this.prisma.portfolio.update({
        where: { id },
        data: {
          slug: dto.slug,
          title: dto.title,
          description: dto.description,
          sortOrder: dto.sortOrder,
          ...(photographerId !== undefined ? { photographerId } : {}),
          ...this.reopenData(user, current.status),
        },
        include,
      });
      return this.present(item, true);
    } catch (error) {
      this.slugConflict(error);
    }
  }

  async setStatus(
    user: AuthUser,
    id: string,
    status: 'DRAFT' | 'APPROVED' | 'REJECTED' | 'HIDDEN',
    note?: string,
  ) {
    if (user.role !== 'ADMIN') throw new ForbiddenException();
    const current = await this.requireManaged(user, id);
    if (
      status === 'APPROVED' &&
      !current.photos.some((photo) => photo.status === 'READY')
    ) {
      throw new BadRequestException(
        'Cần ít nhất một ảnh hợp lệ trước khi duyệt.',
      );
    }
    const reviewNote = note?.trim() || null;
    if (status === 'REJECTED' && !reviewNote)
      throw new BadRequestException('Vui lòng ghi lý do từ chối.');
    const reviewed = status === 'APPROVED' || status === 'REJECTED';
    const item = await this.prisma.portfolio.update({
      where: { id },
      data: {
        status,
        ...(reviewed
          ? { reviewNote, reviewedAt: new Date(), reviewedById: user.id }
          : {}),
      },
      include: {
        ...include,
        photographer: { select: { ...photographerSelect, userId: true } },
      },
    });
    if (reviewed && item.photographer)
      await this.notifications.notify({
        type: 'PORTFOLIO_REVIEWED',
        title:
          status === 'APPROVED'
            ? 'Bộ ảnh đã được duyệt'
            : 'Bộ ảnh cần chỉnh sửa',
        body:
          status === 'APPROVED'
            ? `Bộ ảnh “${item.title}” đã được duyệt và hiển thị công khai.`
            : `Bộ ảnh “${item.title}” chưa được duyệt: ${reviewNote}`,
        links: { PHOTOGRAPHER: `/staff/portfolio/${id}/edit` },
        recipients: { PHOTOGRAPHER: [item.photographer.userId] },
        email: true,
      });
    return this.present(item, true);
  }

  async remove(user: AuthUser, id: string) {
    const item = await this.requireManaged(user, id);
    if (user.role !== 'ADMIN' && item.status !== 'DRAFT')
      throw new ForbiddenException('Chỉ được xóa bộ ảnh nháp của bạn.');
    await this.prisma.portfolio.delete({ where: { id } });
    await Promise.allSettled(
      item.photos.map((photo) => this.storage.remove(photo.objectKey)),
    );
    return { deleted: true };
  }

  async startUpload(user: AuthUser, id: string, dto: StartPhotoUploadDto) {
    const item = await this.requireManaged(user, id);
    const reopen = this.reopenData(user, item.status);
    if (reopen.status)
      await this.prisma.portfolio.update({ where: { id }, data: reopen });
    if (item.photos.length >= 200)
      throw new BadRequestException('Mỗi bộ ảnh tối đa 200 ảnh.');
    const key = `portfolio/${id}/${randomUUID()}`;
    const photo = await this.prisma.portfolioPhoto.create({
      data: {
        portfolioId: id,
        uploaderUserId: user.id,
        objectKey: key,
        originalName: dto.fileName,
        contentType: dto.contentType,
        sizeBytes: dto.sizeBytes,
        sortOrder: item.photos.length,
        uploadExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
    try {
      return {
        photoId: photo.id,
        uploadUrl: await this.storage.uploadUrl(key, dto.contentType),
        expiresAt: photo.uploadExpiresAt,
      };
    } catch (error) {
      await this.prisma.portfolioPhoto.delete({ where: { id: photo.id } });
      throw error;
    }
  }

  async completeUpload(user: AuthUser, id: string, photoId: string) {
    const item = await this.requireManaged(user, id);
    const photo = item.photos.find((value) => value.id === photoId);
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    if (
      photo.status !== 'PENDING' ||
      photo.uploaderUserId !== user.id ||
      photo.uploadExpiresAt < new Date()
    ) {
      throw new BadRequestException('Phiên tải ảnh không còn hợp lệ.');
    }
    await this.storage.verifyImage(
      photo.objectKey,
      photo.contentType,
      photo.sizeBytes,
    );
    const updated = await this.prisma.portfolioPhoto.update({
      where: { id: photoId },
      data: { status: 'READY' },
    });
    return { ...updated, url: await this.storage.viewUrl(updated.objectKey) };
  }

  async updatePhoto(
    user: AuthUser,
    id: string,
    photoId: string,
    dto: UpdatePortfolioPhotoDto,
  ) {
    const item = await this.requireManaged(user, id);
    const photo = item.photos.find((value) => value.id === photoId);
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    const reopen = this.reopenData(user, item.status);
    if (reopen.status && dto.alt !== undefined && dto.alt !== photo.alt)
      await this.prisma.portfolio.update({ where: { id }, data: reopen });
    const updated = await this.prisma.portfolioPhoto.update({
      where: { id: photoId },
      data: dto,
    });
    return {
      ...updated,
      ...(updated.status === 'READY'
        ? { url: await this.storage.viewUrl(updated.objectKey) }
        : {}),
    };
  }

  async removePhoto(user: AuthUser, id: string, photoId: string) {
    const item = await this.requireManaged(user, id);
    const photo = item.photos.find((value) => value.id === photoId);
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    const reopen = this.reopenData(user, item.status);
    if (reopen.status)
      await this.prisma.portfolio.update({ where: { id }, data: reopen });
    if (item.coverPhotoId === photoId)
      await this.prisma.portfolio.update({
        where: { id },
        data: { coverPhotoId: null },
      });
    if (
      item.status === 'APPROVED' &&
      photo.status === 'READY' &&
      item.photos.filter((entry) => entry.status === 'READY').length === 1
    ) {
      await this.prisma.portfolio.update({
        where: { id },
        data: { status: 'DRAFT' },
      });
    }
    await this.prisma.portfolioPhoto.delete({ where: { id: photoId } });
    await this.storage.remove(photo.objectKey).catch(() => undefined);
    return { deleted: true };
  }

  private async list(
    query: PortfolioQueryDto,
    filter: Prisma.PortfolioWhereInput,
    managed: boolean,
  ) {
    const q = query.q?.trim();
    const where: Prisma.PortfolioWhereInput = {
      ...filter,
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.portfolio.findMany({
        where,
        include: listInclude,
        orderBy: query.sort
          ? [{ [query.sort]: query.order }, { id: 'asc' }]
          : [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.portfolio.count({ where }),
    ]);
    const coverIds = rows
      .map((item) => item.coverPhotoId)
      .filter((value): value is string => Boolean(value));
    const covers = new Map(
      (
        await this.prisma.portfolioPhoto.findMany({
          where: { id: { in: coverIds }, status: 'READY' },
        })
      ).map((photo) => [photo.id, photo]),
    );
    return {
      rows: await Promise.all(
        rows.map(async (item) => {
          const cover = item.coverPhotoId
            ? covers.get(item.coverPhotoId)
            : undefined;
          return {
            ...(await this.present(
              cover ? { ...item, photos: [cover] } : item,
              managed,
            )),
            photoCount: item._count.photos,
          };
        }),
      ),
      total,
      page: query.page,
      perPage: query.perPage,
    };
  }

  private async present(
    item: Prisma.PortfolioGetPayload<{ include: typeof include }>,
    managed: boolean,
  ) {
    const photos = item.photos.filter(
      (photo) => managed || photo.status === 'READY',
    );
    if (!managed && item.coverPhotoId) {
      const index = photos.findIndex((photo) => photo.id === item.coverPhotoId);
      if (index > 0) photos.unshift(...photos.splice(index, 1));
    }
    return {
      id: item.id,
      slug: item.slug,
      title: item.title,
      description: item.description,
      status: item.status,
      sortOrder: item.sortOrder,
      coverPhotoId: item.coverPhotoId,
      ...(managed
        ? {
            reviewNote: item.reviewNote,
            submittedAt: item.submittedAt,
            reviewedAt: item.reviewedAt,
          }
        : {}),
      photographerId: item.photographerId,
      photographer: item.photographer,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      photos: await Promise.all(
        photos.map(async (photo) => ({
          id: photo.id,
          originalName: photo.originalName,
          contentType: photo.contentType,
          sizeBytes: photo.sizeBytes,
          alt: photo.alt,
          sortOrder: photo.sortOrder,
          status: photo.status,
          ...(photo.status === 'READY'
            ? { url: await this.storage.viewUrl(photo.objectKey) }
            : {}),
        })),
      ),
    };
  }

  private async requireManaged(user: AuthUser, id: string) {
    const owner = await this.ownerFilter(user);
    const item = await this.prisma.portfolio.findFirst({
      where: { id, ...owner },
      include,
    });
    if (!item) throw new NotFoundException('Không tìm thấy bộ ảnh.');
    return item;
  }

  private async ownerFilter(
    user: AuthUser,
  ): Promise<Prisma.PortfolioWhereInput> {
    if (user.role === 'ADMIN') return {};
    if (user.role !== 'PHOTOGRAPHER') throw new ForbiddenException();
    return { photographerId: await this.ownPhotographerId(user.id) };
  }

  private async ownPhotographerId(userId: string) {
    const profile = await this.prisma.photographerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile)
      throw new ForbiddenException('Tài khoản chưa có hồ sơ nhiếp ảnh gia.');
    return profile.id;
  }

  private async requirePhotographer(id: string) {
    const profile = await this.prisma.photographerProfile.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!profile) throw new BadRequestException('Nhiếp ảnh gia không tồn tại.');
  }

  private slugConflict(error: unknown): never {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    )
      throw new ConflictException('Đường dẫn bộ ảnh đã tồn tại.');
    throw error;
  }
}
