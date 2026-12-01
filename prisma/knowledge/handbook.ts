import type { PrismaClient } from '../../src/generated/prisma/client.js';
import {
  versionHash,
  writeVersion,
} from '../../src/modules/ai/knowledge/knowledge-versions.js';
import { normalizeContent } from '../../src/modules/ai/knowledge/normalize.js';
import { bookingDocs } from './handbook-booking.js';
import { deliveryDocs } from './handbook-delivery.js';
import { faqDocs } from './handbook-faq.js';
import { paymentDocs } from './handbook-payment.js';
import { policyDocs } from './handbook-policies.js';
import { prepareDocs } from './handbook-prepare.js';
import { serviceDocs } from './handbook-services.js';
import { sessionDocs } from './handbook-session.js';
import { studioDocs } from './handbook-studio.js';
import type { HandbookDocument } from './handbook-types.js';

export const HANDBOOK: HandbookDocument[] = [
  ...studioDocs,
  ...serviceDocs,
  ...bookingDocs,
  ...prepareDocs,
  ...sessionDocs,
  ...deliveryDocs,
  ...paymentDocs,
  ...policyDocs,
  ...faqDocs,
];

export const handbookContent = (item: HandbookDocument) =>
  `# ${item.title}\n\n${item.body.trim()}`;

const handbookHash = (item: HandbookDocument) =>
  versionHash(
    item.title,
    normalizeContent(handbookContent(item)),
    item.type === 'FAQ',
  );

export type HandbookSummary = {
  created: number;
  updated: number;
  unchanged: number;
  /** Admin edited the document after the last seed: left untouched. */
  keptAdminEdits: string[];
  total: number;
};

/**
 * Upserts the handbook as published knowledge documents (`handbook:<key>`)
 * and queues new versions for indexing. A document an admin edited or
 * disabled is not overwritten or re-published.
 */
export async function seedHandbook(
  prisma: PrismaClient,
  now = new Date(),
): Promise<HandbookSummary> {
  const keys = new Set<string>();
  for (const item of HANDBOOK) {
    if (keys.has(item.key)) throw new Error(`Trùng key handbook: ${item.key}`);
    keys.add(item.key);
  }
  const categories = new Map(
    (
      await prisma.aiKnowledgeCategory.findMany({
        select: { id: true, slug: true },
      })
    ).map((category) => [category.slug, category.id]),
  );
  const summary: HandbookSummary = {
    created: 0,
    updated: 0,
    unchanged: 0,
    keptAdminEdits: [],
    total: HANDBOOK.length,
  };

  for (const item of HANDBOOK) {
    const categoryId = categories.get(item.category);
    if (!categoryId)
      throw new Error(
        `Thiếu danh mục tri thức "${item.category}": chạy migration trước (pnpm db:migrate).`,
      );
    const sourceRef = `handbook:${item.key}`;
    const content = handbookContent(item);
    const seedHash = handbookHash(item);
    const metadata = {
      source: 'lumora-handbook',
      seedHash,
      ...(item.simulated ? { simulatedPolicy: item.simulated } : {}),
    };
    await prisma.$transaction(async (tx) => {
      const existing = await tx.aiKnowledgeDocument.findUnique({
        where: { sourceRef },
      });
      if (!existing) {
        const document = await tx.aiKnowledgeDocument.create({
          data: {
            categoryId,
            title: item.title,
            status: 'PUBLISHED',
            sourceType: item.type,
            sourceRef,
            language: 'vi',
            publishedAt: now,
            metadata,
          },
        });
        await writeVersion(tx, document, {
          title: item.title,
          content,
          queue: true,
        });
        summary.created += 1;
        return;
      }
      const previous =
        (existing.metadata as Record<string, unknown> | null) ?? {};
      const latest = await tx.aiKnowledgeDocumentVersion.findFirst({
        where: { documentId: existing.id },
        orderBy: { version: 'desc' },
        select: { contentHash: true },
      });
      const editedByAdmin =
        latest !== null &&
        latest.contentHash !== previous.seedHash &&
        latest.contentHash !== seedHash;
      if (editedByAdmin) {
        summary.keptAdminEdits.push(sourceRef);
        return;
      }
      if (latest?.contentHash === seedHash && previous.seedHash === seedHash) {
        // Unchanged; re-queue only if a published version never got indexed.
        if (existing.status === 'PUBLISHED')
          await writeVersion(tx, existing, {
            title: item.title,
            content,
            queue: true,
          });
        summary.unchanged += 1;
        return;
      }
      const document = await tx.aiKnowledgeDocument.update({
        where: { id: existing.id },
        data: {
          title: item.title,
          categoryId,
          sourceType: item.type,
          metadata: { ...previous, ...metadata },
        },
      });
      await writeVersion(tx, document, {
        title: item.title,
        content,
        queue: document.status === 'PUBLISHED',
      });
      summary.updated += 1;
    });
  }
  return summary;
}
