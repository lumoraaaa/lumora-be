import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { aiConfig } from '../../../config/ai.config.js';
import { appConfig } from '../../../config/app.config.js';
import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { chunkDocument } from './chunker.js';
import { EmbeddingError } from './embeddings/embedding-provider.js';
import {
  EmbeddingService,
  toVectorLiteral,
} from './embeddings/embedding.service.js';

const POLL_MS = 10_000;
/** Attempts before a version is marked FAILED (retryable errors only). */
export const MAX_INDEX_ATTEMPTS = 3;
/** A PROCESSING job older than this is considered abandoned (crash). */
const STALE_LOCK_MINUTES = 10;
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000];

type ClaimedJob = { id: string; documentId: string; version: number };

/**
 * Timestamps are `timestamp(3)` (no time zone) written by Prisma in UTC, so
 * raw SQL uses `now() AT TIME ZONE 'UTC'` regardless of the session zone.
 *
 * Background indexing without an external queue: versions waiting for
 * embeddings are rows with indexStatus = PENDING. A worker claims one row at
 * a time with `FOR UPDATE SKIP LOCKED`, so several backend instances never
 * process the same version. A version becomes the document's active version
 * only after all its chunks are embedded, and only if no newer version exists.
 */
@Injectable()
export class KnowledgeIndexerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KnowledgeIndexerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<number> | null = null;

  constructor(
    @Inject(aiConfig.KEY) private readonly ai: ConfigType<typeof aiConfig>,
    @Inject(appConfig.KEY) private readonly app: ConfigType<typeof appConfig>,
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingService,
  ) {}

  onModuleInit() {
    if (!this.ai.AI_RAG_INDEXER_ENABLED || this.app.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.kick(), POLL_MS);
    this.timer.unref();
    this.kick();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Starts a pass soon (after a publish) unless one is running. */
  kick() {
    if (!this.ai.AI_RAG_INDEXER_ENABLED || this.app.NODE_ENV === 'test') return;
    void this.runOnce().catch((error: unknown) =>
      this.logger.error('Knowledge indexing pass failed', error as Error),
    );
  }

  /** Processes due jobs until none is left (or `limit`); returns how many ran. */
  runOnce(limit = 50): Promise<number> {
    if (this.running) return this.running;
    this.running = (async () => {
      let processed = 0;
      try {
        while (processed < limit) {
          const job = await this.claim();
          if (!job) break;
          await this.process(job);
          processed += 1;
        }
      } finally {
        this.running = null;
      }
      return processed;
    })();
    return this.running;
  }

  private async claim(): Promise<ClaimedJob | null> {
    const rows = await this.prisma.$queryRaw<ClaimedJob[]>`
      UPDATE "AiKnowledgeDocumentVersion" AS v
      SET "indexStatus" = 'PROCESSING', "lockedAt" = (now() AT TIME ZONE 'UTC'), "attempts" = v."attempts" + 1
      WHERE v.id = (
        SELECT id FROM "AiKnowledgeDocumentVersion"
        WHERE ("indexStatus" = 'PENDING' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= (now() AT TIME ZONE 'UTC')))
           OR ("indexStatus" = 'PROCESSING' AND "lockedAt" < (now() AT TIME ZONE 'UTC') - make_interval(mins => ${STALE_LOCK_MINUTES}))
        ORDER BY "createdAt"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING v.id, v."documentId", v.version`;
    const job = rows[0] ?? null;
    if (job)
      await this.prisma.aiKnowledgeDocument.updateMany({
        where: { id: job.documentId, latestVersion: job.version },
        data: { indexStatus: 'PROCESSING' },
      });
    return job;
  }

  private async process(job: ClaimedJob) {
    const version = await this.prisma.aiKnowledgeDocumentVersion.findUnique({
      where: { id: job.id },
      include: {
        document: {
          select: { id: true, sourceType: true, latestVersion: true },
        },
      },
    });
    if (!version) return;
    if (version.document.latestVersion > version.version) {
      await this.supersede(version.id);
      return;
    }
    const provider = this.embeddings.provider;
    try {
      const chunks = chunkDocument({
        title: version.title,
        content: version.normalizedContent,
        faq: version.document.sourceType === 'FAQ',
      });
      if (!chunks.length)
        throw new EmbeddingError(
          'BAD_REQUEST',
          'Tài liệu không có nội dung để lập chỉ mục.',
        );

      // Reuse vectors of identical text embedded with the same model.
      const reusable = await this.prisma.$queryRaw<
        { contentHash: string; embedding: string }[]
      >`
        SELECT DISTINCT ON ("contentHash") "contentHash", embedding::text AS embedding
        FROM "AiKnowledgeChunk"
        WHERE "contentHash" = ANY(${chunks.map((chunk) => chunk.contentHash)}::text[])
          AND "embeddingModel" = ${provider.model}
          AND "embeddingDims" = ${provider.dimensions}
          AND embedding IS NOT NULL`;
      const known = new Map(
        reusable.map((row) => [row.contentHash, row.embedding]),
      );
      const missing = chunks.filter((chunk) => !known.has(chunk.contentHash));
      let tokens = 0;
      if (missing.length) {
        const result = await this.embeddings.embed(
          missing.map((chunk) => chunk.embeddingText),
        );
        tokens = result.tokens;
        missing.forEach((chunk, index) =>
          known.set(chunk.contentHash, toVectorLiteral(result.vectors[index])),
        );
      }

      const activated = await this.prisma.$transaction(async (tx) => {
        // Serialise activation per document and re-check the version is still current.
        const [document] = await tx.$queryRaw<
          { latestVersion: number; activeVersionId: string | null }[]
        >`
          SELECT "latestVersion", "activeVersionId" FROM "AiKnowledgeDocument" WHERE id = ${version.documentId}::uuid FOR UPDATE`;
        if (!document || document.latestVersion > version.version) return false;
        await tx.aiKnowledgeChunk.deleteMany({
          where: { versionId: version.id },
        });
        for (const chunk of chunks)
          await tx.$executeRaw`
            INSERT INTO "AiKnowledgeChunk"
              (id, "documentId", "versionId", ordinal, "headingPath", content, "embeddingText", "contentHash",
               "tokenCount", embedding, "embeddingModel", "embeddingDims", flags, "createdAt")
            VALUES
              (${randomUUID()}::uuid, ${version.documentId}::uuid, ${version.id}::uuid, ${chunk.ordinal},
               ${chunk.headingPath}::text[], ${chunk.content}, ${chunk.embeddingText}, ${chunk.contentHash},
               ${chunk.tokenCount}, ${known.get(chunk.contentHash)!}::vector, ${provider.model},
               ${provider.dimensions}, ${chunk.flags}::text[], (now() AT TIME ZONE 'UTC'))`;
        const previous = document.activeVersionId;
        await tx.aiKnowledgeDocumentVersion.update({
          where: { id: version.id },
          data: {
            indexStatus: 'INDEXED',
            indexedAt: new Date(),
            lockedAt: null,
            nextAttemptAt: null,
            lastError: null,
            embeddingModel: provider.model,
            embeddingDims: provider.dimensions,
            chunkCount: chunks.length,
            tokenCount: chunks.reduce(
              (sum, chunk) => sum + chunk.tokenCount,
              0,
            ),
            embeddingTokens: tokens,
          },
        });
        await tx.aiKnowledgeDocument.update({
          where: { id: version.documentId },
          data: { activeVersionId: version.id, indexStatus: 'INDEXED' },
        });
        // Chunks of the previous version are no longer reachable.
        if (previous && previous !== version.id)
          await tx.aiKnowledgeChunk.deleteMany({
            where: { versionId: previous },
          });
        return true;
      });
      if (!activated) await this.supersede(version.id);
    } catch (error) {
      await this.fail(
        version.id,
        version.documentId,
        version.version,
        version.attempts,
        error,
      );
    }
  }

  private async supersede(versionId: string) {
    await this.prisma.aiKnowledgeChunk.deleteMany({ where: { versionId } });
    await this.prisma.aiKnowledgeDocumentVersion.update({
      where: { id: versionId },
      data: { indexStatus: 'SUPERSEDED', lockedAt: null, nextAttemptAt: null },
    });
  }

  private async fail(
    versionId: string,
    documentId: string,
    versionNumber: number,
    attempts: number,
    error: unknown,
  ) {
    const embeddingError = error instanceof EmbeddingError ? error : null;
    if (!embeddingError)
      this.logger.error(`Indexing version ${versionId} failed`, error as Error);
    const message = embeddingError?.message ?? 'Lỗi hệ thống khi lập chỉ mục.';
    const retry =
      (embeddingError?.retryable ?? true) && attempts < MAX_INDEX_ATTEMPTS;
    const status = retry ? 'PENDING' : 'FAILED';
    await this.prisma.aiKnowledgeDocumentVersion.update({
      where: { id: versionId },
      data: {
        indexStatus: status,
        lockedAt: null,
        lastError: `${embeddingError?.code ?? 'INTERNAL'}: ${message}`.slice(
          0,
          500,
        ),
        nextAttemptAt: retry
          ? new Date(
              Date.now() +
                BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)],
            )
          : null,
      },
    });
    await this.prisma.aiKnowledgeDocument.updateMany({
      where: { id: documentId, latestVersion: versionNumber },
      data: { indexStatus: status },
    });
  }
}
