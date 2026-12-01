import { Prisma, type PrismaClient } from '../../../generated/prisma/client.js';
import { writeVersion } from './knowledge-versions.js';
import {
  websiteKnowledge,
  type WebsiteKnowledgeDocument,
} from './website-knowledge.js';

export type SyncSummary = {
  created: number;
  updated: number;
  unchanged: number;
  disabled: number;
  total: number;
};

/** Prefixes of `sourceRef` owned by the website sync. */
const SYNC_PREFIXES = ['studio:', 'package:', 'article:', 'page:'];

/**
 * Applies the website knowledge to the database: creates missing documents
 * (published), writes a new version when the source text changed, and
 * disables documents whose source disappeared (e.g. an unpublished article).
 * A document an admin disabled stays disabled. Shared by the service and
 * prisma/seed-knowledge.ts.
 */
export async function syncWebsiteKnowledge(
  prisma: PrismaClient,
  input: { userId?: string | null; now?: Date } = {},
): Promise<SyncSummary> {
  const now = input.now ?? new Date();
  const [studio, packages, articles, categories] = await Promise.all([
    prisma.studioSettings.findUnique({ where: { id: 'lumora' } }),
    prisma.servicePackage.findMany({
      where: { status: 'PUBLISHED', category: { isActive: true } },
      select: {
        slug: true,
        name: true,
        summary: true,
        description: true,
        durationMinutes: true,
        deliveredPhotoCount: true,
        editedPhotoCount: true,
        deliveryDays: true,
        styleTags: true,
        category: { select: { slug: true, name: true } },
        addOns: {
          where: { isActive: true },
          select: { name: true, description: true },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: [{ category: { sortOrder: 'asc' } }, { slug: 'asc' }],
    }),
    prisma.article.findMany({
      where: { status: 'PUBLISHED' },
      select: {
        id: true,
        slug: true,
        title: true,
        excerpt: true,
        content: true,
      },
      orderBy: { publishedAt: 'asc' },
    }),
    prisma.aiKnowledgeCategory.findMany({ select: { id: true, slug: true } }),
  ]);
  const categoryId = (slug: string) =>
    categories.find((category) => category.slug === slug)?.id ??
    categories.find((category) => category.slug === 'huong-dan-khac')?.id ??
    categories[0]?.id;
  const desired = websiteKnowledge({ studio, packages, articles });
  const summary: SyncSummary = {
    created: 0,
    updated: 0,
    unchanged: 0,
    disabled: 0,
    total: desired.length,
  };

  for (const item of desired) {
    const category = categoryId(item.categorySlug);
    if (!category)
      throw new Error('Chưa có danh mục tri thức nào (thiếu migration?).');
    await prisma.$transaction(async (tx) => {
      const existing = await tx.aiKnowledgeDocument.findUnique({
        where: { sourceRef: item.sourceRef },
      });
      if (!existing) {
        const document = await tx.aiKnowledgeDocument.create({
          data: documentData(item, category, now, input.userId),
        });
        await writeVersion(tx, document, {
          title: item.title,
          content: item.content,
          userId: input.userId,
          queue: true,
        });
        summary.created += 1;
        return;
      }
      const metadata =
        (existing.metadata as Record<string, unknown> | null) ?? {};
      const reenable =
        existing.status === 'DISABLED' && metadata.disabledBySync === true;
      const status = reenable ? 'PUBLISHED' : existing.status;
      const document = await tx.aiKnowledgeDocument.update({
        where: { id: existing.id },
        data: {
          title: item.title,
          sourceUrl: item.sourceUrl,
          sourcePublic: item.sourcePublic,
          status,
          lastSyncedAt: now,
          metadata: {
            ...metadata,
            disabledBySync: false,
          } as Prisma.InputJsonValue,
        },
      });
      const result = await writeVersion(tx, document, {
        title: item.title,
        content: item.content,
        userId: input.userId,
        queue: status === 'PUBLISHED',
      });
      if (result.changed || reenable) summary.updated += 1;
      else summary.unchanged += 1;
    });
  }

  const stale = await prisma.aiKnowledgeDocument.findMany({
    where: {
      OR: SYNC_PREFIXES.map((prefix) => ({
        sourceRef: { startsWith: prefix },
      })),
      sourceRef: { notIn: desired.map((item) => item.sourceRef) },
      status: { not: 'DISABLED' },
    },
    select: { id: true, metadata: true },
  });
  for (const document of stale) {
    await prisma.aiKnowledgeDocument.update({
      where: { id: document.id },
      data: {
        status: 'DISABLED',
        lastSyncedAt: now,
        metadata: {
          ...(document.metadata as Record<string, unknown> | null),
          disabledBySync: true,
        } as Prisma.InputJsonValue,
      },
    });
    summary.disabled += 1;
  }
  return summary;
}

function documentData(
  item: WebsiteKnowledgeDocument,
  categoryId: string,
  now: Date,
  userId?: string | null,
) {
  return {
    categoryId,
    title: item.title,
    status: 'PUBLISHED' as const,
    sourceType: item.sourceType,
    sourceRef: item.sourceRef,
    sourceUrl: item.sourceUrl,
    sourcePublic: item.sourcePublic,
    publishedAt: now,
    lastSyncedAt: now,
    createdById: userId ?? null,
    updatedById: userId ?? null,
    metadata: { disabledBySync: false },
  };
}
