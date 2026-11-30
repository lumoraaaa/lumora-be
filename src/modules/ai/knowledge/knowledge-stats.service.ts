import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { EmbeddingService } from './embeddings/embedding.service.js';

const DAY = 24 * 3600 * 1000;

/**
 * Knowledge base and retrieval metrics computed from the database. Customer
 * chat (source CHAT) is reported separately from admin playground tests.
 */
@Injectable()
export class KnowledgeStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingService,
  ) {}

  async overview(days: number) {
    const since = new Date(Date.now() - days * DAY);
    // Columns are UTC `timestamp` without zone; compare with a UTC literal.
    const sinceUtc = since.toISOString();
    const embedding = this.embeddings.describe();
    const [
      byStatus,
      byIndex,
      chunks,
      staleModel,
      retrieval,
      indexingTokens,
      topMisses,
      recentFailures,
    ] = await Promise.all([
      this.prisma.aiKnowledgeDocument.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.aiKnowledgeDocument.groupBy({
        by: ['indexStatus'],
        where: { status: 'PUBLISHED' },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<{ total: bigint; tokens: bigint | null }[]>`
        SELECT count(*) AS total, sum(c."tokenCount") AS tokens
        FROM "AiKnowledgeChunk" c
        JOIN "AiKnowledgeDocument" d ON d."activeVersionId" = c."versionId"
        WHERE d.status = 'PUBLISHED'`,
      this.prisma.$queryRaw<{ total: bigint }[]>`
        SELECT count(*) AS total FROM "AiKnowledgeDocument" d
        JOIN "AiKnowledgeDocumentVersion" v ON v.id = d."activeVersionId"
        WHERE d.status = 'PUBLISHED' AND (v."embeddingModel" IS DISTINCT FROM ${embedding.model} OR v."embeddingDims" IS DISTINCT FROM ${embedding.dimensions})`,
      this.prisma.$queryRaw<
        {
          source: string;
          total: bigint;
          empty: bigint;
          errors: bigint;
          avg: number | null;
          p95: number | null;
          tokens: bigint | null;
        }[]
      >`
        SELECT source::text AS source, count(*) AS total,
               count(*) FILTER (WHERE "resultCount" = 0) AS empty,
               count(*) FILTER (WHERE "errorCode" IS NOT NULL) AS errors,
               avg("latencyMs")::float8 AS avg,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")::float8 AS p95,
               sum("embeddingTokens") AS tokens
        FROM "AiRetrievalLog" WHERE "createdAt" >= ${sinceUtc}::timestamp
        GROUP BY source`,
      this.prisma.aiKnowledgeDocumentVersion.aggregate({
        where: { indexedAt: { gte: since } },
        _sum: { embeddingTokens: true },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<{ query: string; total: bigint; lastAt: Date }[]>`
        SELECT lower(query) AS query, count(*) AS total, max("createdAt") AS "lastAt"
        FROM "AiRetrievalLog"
        WHERE source = 'CHAT' AND "resultCount" = 0 AND "errorCode" IS NULL AND "createdAt" >= ${sinceUtc}::timestamp
        GROUP BY lower(query) ORDER BY count(*) DESC, max("createdAt") DESC LIMIT 10`,
      this.prisma.aiKnowledgeDocumentVersion.findMany({
        where: {
          lastError: { not: null },
          indexStatus: { in: ['FAILED', 'PENDING'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          version: true,
          lastError: true,
          attempts: true,
          indexStatus: true,
          document: { select: { id: true, title: true } },
        },
      }),
    ]);
    const documents = Object.fromEntries(
      byStatus.map((row) => [row.status, row._count._all]),
    );
    const published = Object.fromEntries(
      byIndex.map((row) => [row.indexStatus, row._count._all]),
    );
    const retrievalBySource = Object.fromEntries(
      retrieval.map((row) => [
        row.source,
        {
          total: Number(row.total),
          empty: Number(row.empty),
          errors: Number(row.errors),
          emptyRate: Number(row.total)
            ? Number(row.empty) / Number(row.total)
            : null,
          avgLatencyMs: row.avg === null ? null : Math.round(row.avg),
          p95LatencyMs: row.p95 === null ? null : Math.round(row.p95),
          embeddingTokens: Number(row.tokens ?? 0),
        },
      ]),
    );
    const queryTokens = retrieval.reduce(
      (sum, row) => sum + Number(row.tokens ?? 0),
      0,
    );
    const indexTokens = indexingTokens._sum.embeddingTokens ?? 0;
    return {
      days,
      embedding,
      documents: {
        total: byStatus.reduce((sum, row) => sum + row._count._all, 0),
        published: documents.PUBLISHED ?? 0,
        draft: documents.DRAFT ?? 0,
        disabled: documents.DISABLED ?? 0,
      },
      chunks: {
        total: Number(chunks[0]?.total ?? 0),
        estimatedTokens: Number(chunks[0]?.tokens ?? 0),
      },
      indexing: {
        indexed: published.INDEXED ?? 0,
        waiting:
          (published.PENDING ?? 0) +
          (published.PROCESSING ?? 0) +
          (published.NOT_INDEXED ?? 0),
        failed: published.FAILED ?? 0,
        otherModel: Number(staleModel[0]?.total ?? 0),
        versionsIndexed: indexingTokens._count._all,
        recentFailures,
      },
      retrieval: {
        chat: retrievalBySource.CHAT ?? null,
        playground: retrievalBySource.PLAYGROUND ?? null,
        eval: retrievalBySource.EVAL ?? null,
      },
      usage: {
        indexingTokens: indexTokens,
        queryTokens,
        costMicroUsd:
          embedding.pricePerMillionUsd === null
            ? null
            : this.embeddings.costMicroUsd(indexTokens + queryTokens),
      },
      topMisses: topMisses.map((row) => ({
        query: row.query,
        total: Number(row.total),
        lastAt: row.lastAt,
      })),
    };
  }
}
