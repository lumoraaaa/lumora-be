import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AiIndexStatus } from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../database/prisma.service.js';
import { KnowledgeIndexerService } from './knowledge-indexer.service.js';
import type {
  CreateKnowledgeDocumentDto,
  KnowledgeDocumentQueryDto,
  UpdateKnowledgeDocumentDto,
} from './knowledge.dto.js';
import {
  queueVersion,
  SYNCED_SOURCES,
  writeVersion,
} from './knowledge-versions.js';

const listSelect = {
  id: true,
  title: true,
  status: true,
  sourceType: true,
  sourceUrl: true,
  sourcePublic: true,
  latestVersion: true,
  indexStatus: true,
  lastSyncedAt: true,
  publishedAt: true,
  updatedAt: true,
  createdAt: true,
  category: { select: { id: true, slug: true, name: true } },
  activeVersion: {
    select: {
      version: true,
      chunkCount: true,
      tokenCount: true,
      indexedAt: true,
      embeddingModel: true,
    },
  },
} satisfies Prisma.AiKnowledgeDocumentSelect;

@Injectable()
export class KnowledgeDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly indexer: KnowledgeIndexerService,
  ) {}

  async categories() {
    const rows = await this.prisma.aiKnowledgeCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { documents: true } } },
    });
    return rows.map(({ _count, ...row }) => ({
      ...row,
      documentCount: _count.documents,
    }));
  }

  async list(query: KnowledgeDocumentQueryDto) {
    const q = query.q?.trim();
    const where: Prisma.AiKnowledgeDocumentWhereInput = {
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' } },
              { sourceUrl: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.status === 'DRAFT' ||
      query.status === 'PUBLISHED' ||
      query.status === 'DISABLED'
        ? { status: query.status }
        : {}),
      ...(query.category ? { category: { slug: query.category } } : {}),
      ...(query.state ? { indexStatus: query.state as AiIndexStatus } : {}),
    };
    const sort = [
      'title',
      'status',
      'updatedAt',
      'createdAt',
      'indexStatus',
    ].includes(query.sort ?? '')
      ? query.sort!
      : 'updatedAt';
    const order = query.sort ? query.order : 'desc';
    const [rows, total] = await Promise.all([
      this.prisma.aiKnowledgeDocument.findMany({
        where,
        select: listSelect,
        orderBy: [{ [sort]: order }, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.aiKnowledgeDocument.count({ where }),
    ]);
    return { rows, total };
  }

  async detail(id: string) {
    const document = await this.prisma.aiKnowledgeDocument.findUnique({
      where: { id },
      select: {
        ...listSelect,
        language: true,
        metadata: true,
        sourceRef: true,
        activeVersionId: true,
        versions: {
          orderBy: { version: 'desc' },
          select: {
            id: true,
            version: true,
            title: true,
            indexStatus: true,
            attempts: true,
            lastError: true,
            embeddingModel: true,
            embeddingDims: true,
            chunkCount: true,
            tokenCount: true,
            embeddingTokens: true,
            indexedAt: true,
            createdAt: true,
            createdById: true,
          },
        },
      },
    });
    if (!document) throw new NotFoundException('Không tìm thấy tài liệu.');
    const latest = await this.prisma.aiKnowledgeDocumentVersion.findFirst({
      where: { documentId: id },
      orderBy: { version: 'desc' },
      select: {
        id: true,
        version: true,
        title: true,
        content: true,
        normalizedContent: true,
      },
    });
    const chunks = document.activeVersionId
      ? await this.prisma.aiKnowledgeChunk.findMany({
          where: { versionId: document.activeVersionId },
          orderBy: { ordinal: 'asc' },
          select: {
            id: true,
            ordinal: true,
            headingPath: true,
            content: true,
            tokenCount: true,
            embeddingModel: true,
            embeddingDims: true,
            flags: true,
          },
        })
      : [];
    return {
      ...document,
      latest,
      chunks,
      synced: SYNCED_SOURCES.includes(document.sourceType),
    };
  }

  /** Content of one version (history view). */
  async version(documentId: string, versionId: string) {
    const version = await this.prisma.aiKnowledgeDocumentVersion.findFirst({
      where: { id: versionId, documentId },
      select: {
        id: true,
        version: true,
        title: true,
        content: true,
        indexStatus: true,
        createdAt: true,
      },
    });
    if (!version) throw new NotFoundException('Không tìm thấy phiên bản.');
    return version;
  }

  private async requireCategory(id: string) {
    const category = await this.prisma.aiKnowledgeCategory.findUnique({
      where: { id },
    });
    if (!category) throw new BadRequestException('Danh mục không tồn tại.');
    return category;
  }

  async create(userId: string, dto: CreateKnowledgeDocumentDto) {
    await this.requireCategory(dto.categoryId);
    const publish = Boolean(dto.publish);
    const id = await this.prisma.$transaction(async (tx) => {
      const document = await tx.aiKnowledgeDocument.create({
        data: {
          categoryId: dto.categoryId,
          title: dto.title.trim(),
          sourceType: dto.sourceType ?? 'MANUAL',
          sourceUrl: dto.sourceUrl?.trim() || null,
          sourcePublic: Boolean(dto.sourceUrl && dto.sourcePublic),
          language: dto.language ?? 'vi',
          metadata: (dto.metadata ?? undefined) as
            Prisma.InputJsonValue | undefined,
          status: publish ? 'PUBLISHED' : 'DRAFT',
          publishedAt: publish ? new Date() : null,
          createdById: userId,
          updatedById: userId,
        },
      });
      await writeVersion(tx, document, {
        title: dto.title,
        content: dto.content,
        userId,
        queue: publish,
      });
      return document.id;
    });
    if (publish) this.indexer.kick();
    return this.detail(id);
  }

  async update(userId: string, id: string, dto: UpdateKnowledgeDocumentDto) {
    const current = await this.prisma.aiKnowledgeDocument.findUnique({
      where: { id },
    });
    if (!current) throw new NotFoundException('Không tìm thấy tài liệu.');
    const synced = SYNCED_SOURCES.includes(current.sourceType);
    if (
      synced &&
      (dto.content !== undefined ||
        dto.title !== undefined ||
        dto.sourceType !== undefined)
    )
      throw new BadRequestException(
        'Tài liệu đồng bộ từ website: hãy sửa nội dung ở nguồn rồi đồng bộ lại.',
      );
    if (dto.categoryId) await this.requireCategory(dto.categoryId);
    const publish = dto.publish === true;
    await this.prisma.$transaction(async (tx) => {
      const sourceType = dto.sourceType ?? current.sourceType;
      const sourceUrl =
        dto.sourceUrl === undefined
          ? current.sourceUrl
          : dto.sourceUrl?.trim() || null;
      const document = await tx.aiKnowledgeDocument.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.categoryId ? { categoryId: dto.categoryId } : {}),
          sourceType,
          sourceUrl,
          sourcePublic: Boolean(
            sourceUrl && (dto.sourcePublic ?? current.sourcePublic),
          ),
          ...(dto.language ? { language: dto.language } : {}),
          ...(dto.metadata !== undefined
            ? { metadata: dto.metadata as Prisma.InputJsonValue }
            : {}),
          ...(publish
            ? {
                status: 'PUBLISHED',
                publishedAt: current.publishedAt ?? new Date(),
              }
            : {}),
          updatedById: userId,
        },
      });
      if (
        !synced &&
        (dto.content !== undefined ||
          dto.title !== undefined ||
          dto.sourceType !== undefined ||
          publish)
      ) {
        const latest = await tx.aiKnowledgeDocumentVersion.findFirst({
          where: { documentId: id },
          orderBy: { version: 'desc' },
          select: { content: true, title: true },
        });
        await writeVersion(tx, document, {
          title: dto.title ?? latest?.title ?? document.title,
          content: dto.content ?? latest?.content ?? '',
          userId,
          queue: publish,
        });
      } else if (synced && publish) {
        const latest = await tx.aiKnowledgeDocumentVersion.findFirst({
          where: { documentId: id },
          orderBy: { version: 'desc' },
        });
        if (
          latest &&
          ['NOT_INDEXED', 'FAILED', 'SUPERSEDED'].includes(latest.indexStatus)
        )
          await queueVersion(tx, latest.id, id);
      }
    });
    if (publish) this.indexer.kick();
    return this.detail(id);
  }

  /**
   * DRAFT/DISABLED take effect on the next retrieval (queries only read
   * PUBLISHED documents). PUBLISHED queues the latest version if needed.
   */
  async setStatus(
    userId: string,
    id: string,
    status: 'DRAFT' | 'PUBLISHED' | 'DISABLED',
  ) {
    const current = await this.prisma.aiKnowledgeDocument.findUnique({
      where: { id },
    });
    if (!current) throw new NotFoundException('Không tìm thấy tài liệu.');
    await this.prisma.$transaction(async (tx) => {
      await tx.aiKnowledgeDocument.update({
        where: { id },
        data: {
          status,
          updatedById: userId,
          ...(status === 'PUBLISHED' && !current.publishedAt
            ? { publishedAt: new Date() }
            : {}),
          // An admin decision overrides an earlier automatic disable by the sync.
          metadata: {
            ...(current.metadata as Record<string, unknown> | null),
            disabledBySync: false,
          } as Prisma.InputJsonValue,
        },
      });
      if (status === 'PUBLISHED') {
        const latest = await tx.aiKnowledgeDocumentVersion.findFirst({
          where: { documentId: id },
          orderBy: { version: 'desc' },
        });
        if (
          latest &&
          ['NOT_INDEXED', 'FAILED', 'SUPERSEDED'].includes(latest.indexStatus)
        )
          await queueVersion(tx, latest.id, id);
      }
    });
    if (status === 'PUBLISHED') this.indexer.kick();
    return this.detail(id);
  }

  /** Re-embeds the latest version (e.g. after a failure or a model change). */
  async reindex(id: string) {
    const latest = await this.prisma.aiKnowledgeDocumentVersion.findFirst({
      where: { documentId: id },
      orderBy: { version: 'desc' },
    });
    if (!latest) throw new NotFoundException('Không tìm thấy tài liệu.');
    if (latest.indexStatus === 'PROCESSING')
      throw new BadRequestException('Tài liệu đang được lập chỉ mục.');
    await this.prisma.$transaction((tx) => queueVersion(tx, latest.id, id));
    this.indexer.kick();
    return this.detail(id);
  }

  /** Queues every published document whose active vectors are missing or from another model. */
  async reindexAll(model: string, dims: number) {
    const documents = await this.prisma.aiKnowledgeDocument.findMany({
      where: {
        status: 'PUBLISHED',
        indexStatus: { not: 'PROCESSING' },
        OR: [
          { activeVersionId: null },
          {
            activeVersion: {
              OR: [
                { embeddingModel: { not: model } },
                { embeddingDims: { not: dims } },
                { embeddingModel: null },
              ],
            },
          },
          { indexStatus: 'FAILED' },
        ],
      },
      select: { id: true },
    });
    for (const document of documents) {
      const latest = await this.prisma.aiKnowledgeDocumentVersion.findFirst({
        where: { documentId: document.id },
        orderBy: { version: 'desc' },
      });
      if (latest)
        await this.prisma.$transaction((tx) =>
          queueVersion(tx, latest.id, document.id),
        );
    }
    this.indexer.kick();
    return { queued: documents.length };
  }

  async remove(id: string) {
    const current = await this.prisma.aiKnowledgeDocument.findUnique({
      where: { id },
    });
    if (!current) throw new NotFoundException('Không tìm thấy tài liệu.');
    if (SYNCED_SOURCES.includes(current.sourceType))
      throw new BadRequestException(
        'Tài liệu đồng bộ từ website sẽ được tạo lại ở lần đồng bộ sau; hãy vô hiệu hóa thay vì xóa.',
      );
    // Versions and chunks are removed by ON DELETE CASCADE.
    await this.prisma.aiKnowledgeDocument.update({
      where: { id },
      data: { activeVersionId: null },
    });
    await this.prisma.aiKnowledgeDocument.delete({ where: { id } });
    return { deleted: true };
  }
}
