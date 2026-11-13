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
  ) {}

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
          ...(user.role === 'PHOTOGRAPHER' && current.status === 'APPROVED'
            ? { status: 'DRAFT' as const }
            : {}),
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
    status: 'DRAFT' | 'APPROVED' | 'HIDDEN',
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
    const item = await this.prisma.portfolio.update({
      where: { id },
      data: { status },
      include,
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
    if (user.role === 'PHOTOGRAPHER' && item.status === 'APPROVED') {
      await this.prisma.portfolio.update({
        where: { id },
        data: { status: 'DRAFT' },
      });
    }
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
    if (user.role === 'PHOTOGRAPHER' && item.status === 'APPROVED')
      await this.prisma.portfolio.update({
        where: { id },
        data: { status: 'DRAFT' },
      });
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
    if (user.role === 'PHOTOGRAPHER' && item.status === 'APPROVED')
      await this.prisma.portfolio.update({
        where: { id },
        data: { status: 'DRAFT' },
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
    return {
      rows: await Promise.all(
        rows.map(async (item) => ({
          ...(await this.present(item, managed)),
          photoCount: item._count.photos,
        })),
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
    return {
      id: item.id,
      slug: item.slug,
      title: item.title,
      description: item.description,
      status: item.status,
      sortOrder: item.sortOrder,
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
