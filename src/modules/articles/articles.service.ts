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
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import {
  articleAssetIds,
  articleText,
  emptyArticleDocument,
  normalizeArticleDocument,
  type ArticleDocument,
} from './article-content.js';
import type {
  ArticleQueryDto,
  ArticleStatusDto,
  ArticleUploadDto,
  CreateArticleDto,
  UpdateArticleDto,
} from './articles.dto.js';

@Injectable()
export class ArticlesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PortfolioStorageService,
  ) {}

  listPublic(query: ArticleQueryDto) {
    return this.list(query, false);
  }
  listAdmin(query: ArticleQueryDto) {
    return this.list(query, true);
  }

  private async list(query: ArticleQueryDto, admin: boolean) {
    const q = query.q?.trim();
    const where: Prisma.ArticleWhereInput = {
      status: admin ? query.status : 'PUBLISHED',
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q, mode: 'insensitive' } },
              { excerpt: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.article.findMany({
        where,
        select: {
          id: true,
          slug: true,
          title: true,
          excerpt: true,
          coverAssetId: true,
          status: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
          author: { select: { id: true, name: true } },
        },
        orderBy: query.sort
          ? [{ [query.sort]: query.order }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.article.count({ where }),
    ]);
    return { rows, total, page: query.page, perPage: query.perPage };
  }

  async publicDetail(slug: string) {
    const item = await this.prisma.article.findFirst({
      where: { slug, status: 'PUBLISHED' },
      include: { author: { select: { id: true, name: true } } },
    });
    if (!item) throw new NotFoundException('Không tìm thấy bài viết.');
    return item;
  }

  async adminDetail(id: string) {
    const item = await this.prisma.article.findUnique({
      where: { id },
      include: { author: { select: { id: true, name: true } } },
    });
    if (!item) throw new NotFoundException('Không tìm thấy bài viết.');
    return item;
  }

  async create(user: AuthUser, dto: CreateArticleDto) {
    const content = normalizeArticleDocument(
      dto.content ?? emptyArticleDocument,
    );
    if (dto.coverAssetId)
      throw new BadRequestException('Hãy lưu bản nháp trước khi thêm ảnh bìa.');
    try {
      return await this.prisma.article.create({
        data: {
          authorId: user.id,
          slug: dto.slug,
          title: dto.title.trim(),
          excerpt: dto.excerpt?.trim() || null,
          content: content as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      this.throwSlugConflict(error);
    }
  }

  async update(id: string, dto: UpdateArticleDto) {
    const current = await this.adminDetail(id);
    const content =
      dto.content === undefined
        ? normalizeArticleDocument(current.content)
        : normalizeArticleDocument(dto.content);
    await this.validateAssets(
      id,
      content,
      dto.coverAssetId === undefined ? current.coverAssetId : dto.coverAssetId,
    );
    if (current.status === 'PUBLISHED' && !articleText(content))
      throw new BadRequestException('Bài công khai phải có nội dung.');
    try {
      return await this.prisma.article.update({
        where: { id },
        data: {
          slug: dto.slug,
          title: dto.title?.trim(),
          excerpt:
            dto.excerpt === undefined ? undefined : dto.excerpt.trim() || null,
          content:
            dto.content === undefined
              ? undefined
              : (content as Prisma.InputJsonValue),
          coverAssetId: dto.coverAssetId,
        },
      });
    } catch (error) {
      this.throwSlugConflict(error);
    }
  }

  async setStatus(id: string, status: ArticleStatusDto['status']) {
    const article = await this.adminDetail(id);
    const content = normalizeArticleDocument(article.content);
    if (status === 'PUBLISHED') {
      if (!articleText(content))
        throw new BadRequestException('Hãy nhập nội dung trước khi công khai.');
      await this.validateAssets(id, content, article.coverAssetId);
    }
    return this.prisma.article.update({
      where: { id },
      data: {
        status,
        publishedAt:
          status === 'PUBLISHED'
            ? (article.publishedAt ?? new Date())
            : article.publishedAt,
      },
    });
  }

  async remove(id: string) {
    await this.adminDetail(id);
    const assets = await this.prisma.articleAsset.findMany({
      where: { articleId: id },
      select: { objectKey: true },
    });
    await this.prisma.article.delete({ where: { id } });
    await Promise.allSettled(
      assets.map((asset) => this.storage.remove(asset.objectKey)),
    );
    return { deleted: true };
  }

  async startUpload(id: string, dto: ArticleUploadDto) {
    await this.adminDetail(id);
    const asset = await this.prisma.articleAsset.create({
      data: {
        articleId: id,
        objectKey: `articles/${id}/${randomUUID()}`,
        originalName: dto.fileName,
        contentType: dto.contentType,
        sizeBytes: dto.sizeBytes,
        uploadExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
    try {
      return {
        assetId: asset.id,
        uploadUrl: await this.storage.uploadUrl(
          asset.objectKey,
          dto.contentType,
        ),
      };
    } catch (error) {
      await this.prisma.articleAsset.delete({ where: { id: asset.id } });
      throw error;
    }
  }

  async completeUpload(id: string, assetId: string) {
    const asset = await this.prisma.articleAsset.findFirst({
      where: { id: assetId, articleId: id },
    });
    if (!asset) throw new NotFoundException('Không tìm thấy ảnh.');
    if (asset.status !== 'PENDING' || asset.uploadExpiresAt < new Date())
      throw new BadRequestException('Phiên tải ảnh đã hết hạn.');
    await this.storage.verifyImage(
      asset.objectKey,
      asset.contentType,
      asset.sizeBytes,
    );
    await this.prisma.articleAsset.update({
      where: { id: assetId },
      data: { status: 'READY' },
    });
    return { assetId };
  }

  async media(id: string) {
    const asset = await this.prisma.articleAsset.findFirst({
      where: { id, status: 'READY' },
    });
    if (!asset) throw new NotFoundException('Không tìm thấy ảnh.');
    return this.storage.readImage(asset.objectKey);
  }

  private async validateAssets(
    articleId: string,
    content: ArticleDocument,
    coverAssetId?: string | null,
  ) {
    const ids = [
      ...new Set([
        ...articleAssetIds(content),
        ...(coverAssetId ? [coverAssetId] : []),
      ]),
    ];
    if (!ids.length) return;
    const count = await this.prisma.articleAsset.count({
      where: { articleId, id: { in: ids }, status: 'READY' },
    });
    if (count !== ids.length)
      throw new BadRequestException(
        'Ảnh trong bài viết chưa tải xong hoặc không thuộc bài viết.',
      );
  }

  private throwSlugConflict(error: unknown): never {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'P2002'
    )
      throw new ConflictException('Đường dẫn bài viết đã tồn tại.');
    throw error;
  }
}
