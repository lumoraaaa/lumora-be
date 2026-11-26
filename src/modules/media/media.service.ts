import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import { photographerVisibleStatuses } from '../shoots/shoots.service.js';
import type {
  MediaQueryDto,
  MediaSource,
  MediaUpdateDto,
  MediaUploadDto,
} from './media.dto.js';

type MediaRow = {
  id: string;
  source: MediaSource;
  sourceId: string | null;
  sourceTitle: string | null;
  ownerName: string;
  originalName: string;
  title: string;
  alt: string | null;
  kind: string | null;
  sizeBytes: number;
  contentType: string;
  createdAt: Date;
  status: 'PENDING' | 'READY';
  url: string | null;
};

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PortfolioStorageService,
  ) {}

  async list(user: AuthUser, query: MediaQueryDto) {
    if (query.source === 'ARTICLE' && user.role !== 'ADMIN')
      throw new ForbiddenException();
    const q = query.q?.trim();
    const page = query.page;
    const perPage = query.perPage;
    const skip = (page - 1) * perPage;
    const orderBy = [{ [query.sort]: query.order }, { id: 'asc' as const }];
    let rows: MediaRow[];
    let total: number;

    if (query.source === 'LIBRARY') {
      const where: Prisma.MediaAssetWhereInput = {
        ...(user.role === 'ADMIN' ? {} : { ownerUserId: user.id }),
        ...(q
          ? {
              OR: [
                { originalName: { contains: q, mode: 'insensitive' } },
                { title: { contains: q, mode: 'insensitive' } },
                { alt: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [assets, count] = await Promise.all([
        this.prisma.mediaAsset.findMany({
          where,
          include: { owner: { select: { name: true } } },
          orderBy,
          skip,
          take: perPage,
        }),
        this.prisma.mediaAsset.count({ where }),
      ]);
      total = count;
      rows = await Promise.all(
        assets.map(async (asset) => ({
          id: asset.id,
          source: 'LIBRARY' as const,
          sourceId: null,
          sourceTitle: null,
          ownerName: asset.owner.name,
          originalName: asset.originalName,
          title: asset.title,
          alt: asset.alt,
          kind: null,
          sizeBytes: asset.sizeBytes,
          contentType: asset.contentType,
          createdAt: asset.createdAt,
          status: asset.status,
          url:
            asset.status === 'READY'
              ? await this.storage.viewUrl(asset.objectKey)
              : null,
        })),
      );
    } else if (query.source === 'PORTFOLIO') {
      const profileId = await this.photographerId(user);
      const where: Prisma.PortfolioPhotoWhereInput = {
        status: 'READY',
        ...(user.role === 'ADMIN'
          ? {}
          : { portfolio: { photographerId: profileId ?? undefined } }),
        ...(q
          ? {
              OR: [
                { originalName: { contains: q, mode: 'insensitive' } },
                { alt: { contains: q, mode: 'insensitive' } },
                { portfolio: { title: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      if (user.role !== 'ADMIN' && !profileId)
        return { rows: [], total: 0, page, perPage };
      const [photos, count] = await Promise.all([
        this.prisma.portfolioPhoto.findMany({
          where,
          include: {
            portfolio: {
              select: {
                title: true,
                photographer: { select: { displayName: true } },
              },
            },
          },
          orderBy,
          skip,
          take: perPage,
        }),
        this.prisma.portfolioPhoto.count({ where }),
      ]);
      total = count;
      rows = await Promise.all(
        photos.map(async (photo) => ({
          id: photo.id,
          source: 'PORTFOLIO' as const,
          sourceId: photo.portfolioId,
          sourceTitle: photo.portfolio.title,
          ownerName: photo.portfolio.photographer?.displayName ?? 'Studio',
          originalName: photo.originalName,
          title: photo.originalName,
          alt: photo.alt,
          kind: null,
          sizeBytes: photo.sizeBytes,
          contentType: photo.contentType,
          createdAt: photo.createdAt,
          status: 'READY' as const,
          url: await this.storage.viewUrl(photo.objectKey),
        })),
      );
    } else if (query.source === 'SHOOT') {
      const profileId = await this.photographerId(user);
      if (user.role !== 'ADMIN' && !profileId)
        return { rows: [], total: 0, page, perPage };
      const where: Prisma.ShootPhotoWhereInput = {
        status: 'READY',
        ...(user.role === 'ADMIN'
          ? {}
          : {
              booking: {
                photographerId: profileId!,
                status: { in: photographerVisibleStatuses },
              },
            }),
        ...(q
          ? {
              OR: [
                { originalName: { contains: q, mode: 'insensitive' } },
                { booking: { code: { contains: q, mode: 'insensitive' } } },
                {
                  booking: {
                    customerName: { contains: q, mode: 'insensitive' },
                  },
                },
              ],
            }
          : {}),
      };
      const [photos, count] = await Promise.all([
        this.prisma.shootPhoto.findMany({
          where,
          include: {
            booking: {
              select: {
                code: true,
                customerName: true,
                photographer: { select: { displayName: true } },
              },
            },
          },
          orderBy,
          skip,
          take: perPage,
        }),
        this.prisma.shootPhoto.count({ where }),
      ]);
      total = count;
      rows = await Promise.all(
        photos.map(async (photo) => ({
          id: photo.id,
          source: 'SHOOT' as const,
          sourceId: photo.bookingId,
          sourceTitle: `${photo.booking.code ?? photo.booking.customerName}`,
          ownerName: photo.booking.photographer.displayName,
          originalName: photo.originalName,
          title: photo.originalName,
          alt: null,
          kind: photo.kind,
          sizeBytes: photo.sizeBytes,
          contentType: photo.contentType,
          createdAt: photo.createdAt,
          status: 'READY' as const,
          url: await this.storage.viewUrl(photo.objectKey),
        })),
      );
    } else {
      const where: Prisma.ArticleAssetWhereInput = {
        status: 'READY',
        ...(q
          ? {
              OR: [
                { originalName: { contains: q, mode: 'insensitive' } },
                { article: { title: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const [assets, count] = await Promise.all([
        this.prisma.articleAsset.findMany({
          where,
          include: {
            article: {
              select: {
                title: true,
                author: { select: { name: true } },
              },
            },
          },
          orderBy,
          skip,
          take: perPage,
        }),
        this.prisma.articleAsset.count({ where }),
      ]);
      total = count;
      rows = await Promise.all(
        assets.map(async (asset) => ({
          id: asset.id,
          source: 'ARTICLE' as const,
          sourceId: asset.articleId,
          sourceTitle: asset.article.title,
          ownerName: asset.article.author.name,
          originalName: asset.originalName,
          title: asset.originalName,
          alt: null,
          kind: null,
          sizeBytes: asset.sizeBytes,
          contentType: asset.contentType,
          createdAt: asset.createdAt,
          status: 'READY' as const,
          url: await this.storage.viewUrl(asset.objectKey),
        })),
      );
    }
    return { rows, total, page, perPage };
  }

  async startUpload(user: AuthUser, dto: MediaUploadDto) {
    const id = randomUUID();
    const objectKey = `media/${user.id}/${id}`;
    const name = dto.fileName.trim();
    const asset = await this.prisma.mediaAsset.create({
      data: {
        id,
        ownerUserId: user.id,
        objectKey,
        originalName: name,
        title: name.replace(/\.[^.]+$/, '').slice(0, 150) || 'Ảnh',
        contentType: dto.contentType,
        sizeBytes: dto.sizeBytes,
        uploadExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
    try {
      return {
        id: asset.id,
        uploadUrl: await this.storage.uploadUrl(objectKey, dto.contentType),
        expiresAt: asset.uploadExpiresAt,
      };
    } catch (error) {
      await this.prisma.mediaAsset.delete({ where: { id } });
      throw error;
    }
  }

  async completeUpload(user: AuthUser, id: string) {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id, ownerUserId: user.id },
    });
    if (!asset) throw new NotFoundException('Không tìm thấy ảnh.');
    if (asset.status !== 'PENDING' || asset.uploadExpiresAt < new Date())
      throw new BadRequestException('Phiên tải ảnh không còn hợp lệ.');
    await this.storage.verifyImage(
      asset.objectKey,
      asset.contentType,
      asset.sizeBytes,
    );
    await this.prisma.mediaAsset.update({
      where: { id },
      data: { status: 'READY' },
    });
    return { id, status: 'READY' };
  }

  async url(user: AuthUser, id: string) {
    const asset = await this.findAllowed(user, id);
    if (asset.status !== 'READY')
      throw new NotFoundException('Ảnh chưa sẵn sàng.');
    return { url: await this.storage.viewUrl(asset.objectKey) };
  }

  async update(user: AuthUser, id: string, dto: MediaUpdateDto) {
    await this.findAllowed(user, id);
    if (dto.title !== undefined && !dto.title.trim())
      throw new BadRequestException('Tên ảnh không được để trống.');
    return this.prisma.mediaAsset.update({
      where: { id },
      data: {
        title: dto.title?.trim(),
        alt: dto.alt === undefined ? undefined : dto.alt.trim() || null,
      },
      select: { id: true, title: true, alt: true },
    });
  }

  async remove(user: AuthUser, id: string) {
    const asset = await this.findAllowed(user, id);
    if (asset.status === 'READY') await this.storage.remove(asset.objectKey);
    await this.prisma.mediaAsset.delete({ where: { id } });
    return { deleted: true };
  }

  private async findAllowed(user: AuthUser, id: string) {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: {
        id,
        ...(user.role === 'ADMIN' ? {} : { ownerUserId: user.id }),
      },
    });
    if (!asset) throw new NotFoundException('Không tìm thấy ảnh.');
    return asset;
  }

  private async photographerId(user: AuthUser) {
    if (user.role === 'ADMIN') return null;
    const profile = await this.prisma.photographerProfile.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    return profile?.id ?? null;
  }
}
