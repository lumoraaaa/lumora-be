import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import type {
  AiIndexStatus,
  AiKnowledgeSourceType,
} from '../../../generated/prisma/enums.js';
import { normalizeContent } from './normalize.js';

/**
 * Document versioning shared by the admin service, the website sync and
 * prisma/seed-knowledge.ts (no Nest or env dependencies).
 */
type Tx = Prisma.TransactionClient;

/** Sources whose content is managed by the website sync, not edited here. */
export const SYNCED_SOURCES: AiKnowledgeSourceType[] = [
  'WEBSITE_PAGE',
  'STUDIO_SETTINGS',
  'ARTICLE',
];

export function versionHash(
  title: string,
  normalizedContent: string,
  faq: boolean,
) {
  return createHash('sha256')
    .update(`${title}\n${faq ? 'faq' : 'doc'}\n${normalizedContent}`)
    .digest('hex');
}

/**
 * Writes a new version when title or content changed. Older versions that
 * were never activated are marked SUPERSEDED so they are not indexed later.
 * `queue` puts the version in the indexing queue (publish); otherwise it is
 * kept as an unindexed draft.
 */
export async function writeVersion(
  tx: Tx,
  document: {
    id: string;
    latestVersion: number;
    sourceType: AiKnowledgeSourceType;
  },
  input: {
    title: string;
    content: string;
    userId?: string | null;
    queue: boolean;
  },
) {
  const normalizedContent = normalizeContent(input.content);
  if (normalizedContent.length < 10)
    throw new BadRequestException('Nội dung tài liệu quá ngắn.');
  const contentHash = versionHash(
    input.title.trim(),
    normalizedContent,
    document.sourceType === 'FAQ',
  );
  const latest = await tx.aiKnowledgeDocumentVersion.findFirst({
    where: { documentId: document.id },
    orderBy: { version: 'desc' },
  });
  if (latest && latest.contentHash === contentHash) {
    if (
      input.queue &&
      ['NOT_INDEXED', 'FAILED', 'SUPERSEDED'].includes(latest.indexStatus)
    )
      await queueVersion(tx, latest.id, document.id);
    return { changed: false, versionId: latest.id };
  }
  const version = (latest?.version ?? document.latestVersion) + 1;
  const status: AiIndexStatus = input.queue ? 'PENDING' : 'NOT_INDEXED';
  const created = await tx.aiKnowledgeDocumentVersion.create({
    data: {
      documentId: document.id,
      version,
      title: input.title.trim(),
      content: input.content,
      normalizedContent,
      contentHash,
      indexStatus: status,
      nextAttemptAt: input.queue ? new Date() : null,
      createdById: input.userId ?? null,
    },
  });
  await tx.aiKnowledgeDocumentVersion.updateMany({
    where: {
      documentId: document.id,
      version: { lt: version },
      indexStatus: { in: ['NOT_INDEXED', 'PENDING', 'FAILED'] },
    },
    data: { indexStatus: 'SUPERSEDED', nextAttemptAt: null },
  });
  await tx.aiKnowledgeDocument.update({
    where: { id: document.id },
    data: { latestVersion: version, indexStatus: status },
  });
  return { changed: true, versionId: created.id };
}

export async function queueVersion(
  tx: Tx,
  versionId: string,
  documentId: string,
) {
  await tx.aiKnowledgeDocumentVersion.update({
    where: { id: versionId },
    data: {
      indexStatus: 'PENDING',
      attempts: 0,
      nextAttemptAt: new Date(),
      lastError: null,
      lockedAt: null,
    },
  });
  await tx.aiKnowledgeDocument.update({
    where: { id: documentId },
    data: { indexStatus: 'PENDING' },
  });
}
