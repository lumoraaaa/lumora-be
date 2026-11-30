import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AiRetrievalSource } from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../database/prisma.service.js';
import { redact } from '../orchestrator/guards.js';
import { EmbeddingError } from './embeddings/embedding-provider.js';
import {
  EmbeddingService,
  toVectorLiteral,
} from './embeddings/embedding.service.js';
import { estimateTokens, foldVietnamese } from './normalize.js';

export type RetrievalOptions = {
  query: string;
  topK: number;
  /** Minimum cosine similarity for a vector match (not a probability). */
  minScore: number;
  hybrid: boolean;
  maxContextTokens: number;
  categorySlug?: string | null;
  language?: string | null;
  /** Earlier customer messages, newest last, for follow-up questions. */
  history?: string[];
  source: AiRetrievalSource;
  conversationId?: string | null;
};

export type RetrievedChunk = {
  citationId: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  documentVersion: number;
  category: { slug: string; name: string };
  headingPath: string[];
  content: string;
  tokenCount: number;
  /** Cosine similarity of the chunk and the query embedding. */
  similarityScore: number;
  /** 1-based rank in keyword search, null when not matched. */
  keywordRank: number | null;
  sourceUrl: string | null;
  sourcePublic: boolean;
};

export type RetrievalResult = {
  query: string;
  searchQuery: string;
  contextual: boolean;
  results: RetrievedChunk[];
  /** Exactly the passage text given to the model. */
  context: string;
  contextTokens: number;
  latencyMs: number;
  embedding: { model: string; tokens: number };
  logId: string | null;
  errorCode: string | null;
};

type Row = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  documentVersion: number;
  categorySlug: string;
  categoryName: string;
  headingPath: string[];
  content: string;
  tokenCount: number;
  contentHash: string;
  sourceUrl: string | null;
  sourcePublic: boolean;
  score: number;
};

const FOLLOW_UP =
  /^(con|the|vay|neu vay|neu the|cai do|cai nay|no|thi sao|sao|va|roi|the con)\b|\b(do|nay|the nao|thi sao|nhu vay|cai do)\s*\??$/;
const KEYWORD_STOPWORDS = new Set(
  'la va cua co khong cho duoc cac nhung mot khi thi minh ban toi ve voi tai nay do nao gi de o tu den nhu se da dang roi nhe a oi vay the sao lam bao nhieu'.split(
    ' ',
  ),
);
/** At most this many chunks from one document, to keep context varied. */
const MAX_PER_DOCUMENT = 3;
/** Reciprocal rank fusion constant. */
const RRF_K = 60;

/** Adds the previous customer message to elliptical follow-ups ("còn đổi lịch thì sao?"). */
export function contextualQuery(
  query: string,
  history: string[] = [],
): { text: string; contextual: boolean } {
  const previous = [...history]
    .reverse()
    .find((message) => message.trim() && message.trim() !== query.trim());
  if (!previous) return { text: query, contextual: false };
  const folded = foldVietnamese(query).trim();
  const words = folded.split(/\s+/).filter(Boolean);
  if (words.length <= 3 || FOLLOW_UP.test(folded))
    return {
      text: `${previous.trim().slice(0, 300)}\n${query}`,
      contextual: true,
    };
  return { text: query, contextual: false };
}

/** OR-query of meaningful folded words for `to_tsquery('simple', …)`. */
export function keywordQuery(text: string): string | null {
  const terms = [
    ...new Set(
      foldVietnamese(text)
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 2 && !KEYWORD_STOPWORDS.has(word)),
    ),
  ].slice(0, 20);
  return terms.length ? terms.join(' | ') : null;
}

@Injectable()
export class KnowledgeRetrievalService {
  private readonly logger = new Logger(KnowledgeRetrievalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingService,
  ) {}

  async search(options: RetrievalOptions): Promise<RetrievalResult> {
    const started = Date.now();
    const provider = this.embeddings.provider;
    const { text: searchQuery, contextual } = contextualQuery(
      options.query,
      options.history,
    );
    const category = options.categorySlug?.trim() || null;
    const language = options.language?.trim() || null;
    let errorCode: string | null = null;
    let tokens = 0;
    let rows: (Row & { keywordRank: number | null; fused: number })[] = [];
    try {
      const embedded = await this.embeddings.embed([searchQuery]);
      tokens = embedded.tokens;
      const vector = toVectorLiteral(embedded.vectors[0]);
      const candidates = Math.min(50, options.topK * 4);
      const vectorRows = await this.prisma.$queryRaw<Row[]>`
        SELECT c.id AS "chunkId", c."documentId", d.title AS "documentTitle", v.version AS "documentVersion",
               k.slug AS "categorySlug", k.name AS "categoryName", c."headingPath", c.content, c."tokenCount",
               c."contentHash", d."sourceUrl", d."sourcePublic",
               (1 - (c.embedding <=> ${vector}::vector))::float8 AS score
        FROM "AiKnowledgeChunk" c
        JOIN "AiKnowledgeDocument" d ON d.id = c."documentId" AND d."activeVersionId" = c."versionId"
        JOIN "AiKnowledgeDocumentVersion" v ON v.id = c."versionId"
        JOIN "AiKnowledgeCategory" k ON k.id = d."categoryId"
        WHERE d.status = 'PUBLISHED' AND k."isActive"
          AND c.embedding IS NOT NULL AND c."embeddingModel" = ${provider.model} AND c."embeddingDims" = ${provider.dimensions}
          AND NOT ('suspicious_instructions' = ANY(c.flags))
          AND (${category}::text IS NULL OR k.slug = ${category})
          AND (${language}::text IS NULL OR d.language = ${language})
        ORDER BY c.embedding <=> ${vector}::vector
        LIMIT ${candidates}`;
      const byId = new Map(
        vectorRows.map((row, index) => [
          row.chunkId,
          { ...row, vectorRank: index + 1, keywordRank: null as number | null },
        ]),
      );

      const keywords = options.hybrid ? keywordQuery(searchQuery) : null;
      if (keywords) {
        const keywordRows = await this.prisma.$queryRaw<
          (Row & { rank: number })[]
        >`
          SELECT c.id AS "chunkId", c."documentId", d.title AS "documentTitle", v.version AS "documentVersion",
                 k.slug AS "categorySlug", k.name AS "categoryName", c."headingPath", c.content, c."tokenCount",
                 c."contentHash", d."sourceUrl", d."sourcePublic",
                 (1 - (c.embedding <=> ${vector}::vector))::float8 AS score,
                 ts_rank_cd(to_tsvector('simple', unaccent(c."embeddingText")), to_tsquery('simple', ${keywords})) AS rank
          FROM "AiKnowledgeChunk" c
          JOIN "AiKnowledgeDocument" d ON d.id = c."documentId" AND d."activeVersionId" = c."versionId"
          JOIN "AiKnowledgeDocumentVersion" v ON v.id = c."versionId"
          JOIN "AiKnowledgeCategory" k ON k.id = d."categoryId"
          WHERE d.status = 'PUBLISHED' AND k."isActive"
            AND c.embedding IS NOT NULL AND c."embeddingModel" = ${provider.model} AND c."embeddingDims" = ${provider.dimensions}
            AND NOT ('suspicious_instructions' = ANY(c.flags))
            AND (${category}::text IS NULL OR k.slug = ${category})
            AND (${language}::text IS NULL OR d.language = ${language})
            AND to_tsvector('simple', unaccent(c."embeddingText")) @@ to_tsquery('simple', ${keywords})
          ORDER BY rank DESC
          LIMIT ${candidates}`;
        keywordRows.forEach((row, index) => {
          const existing = byId.get(row.chunkId);
          if (existing) existing.keywordRank = index + 1;
          else
            byId.set(row.chunkId, {
              ...row,
              vectorRank: Number.POSITIVE_INFINITY,
              keywordRank: index + 1,
            });
        });
      }

      // Relevance is decided by vector similarity alone; keyword matches only
      // re-rank admitted chunks (reciprocal rank fusion). Letting keyword hits
      // bypass the threshold admitted generic words ("studio", "lịch") and
      // broke rejection of out-of-scope questions in evaluation.
      rows = [...byId.values()]
        .filter((row) => row.score >= options.minScore)
        .map((row) => ({
          ...row,
          fused:
            1 / (RRF_K + row.vectorRank) +
            (row.keywordRank ? 1 / (RRF_K + row.keywordRank) : 0),
        }))
        .sort((a, b) =>
          options.hybrid ? b.fused - a.fused : b.score - a.score,
        );
    } catch (error) {
      errorCode = error instanceof EmbeddingError ? error.code : 'INTERNAL';
      if (!(error instanceof EmbeddingError))
        this.logger.error('Knowledge retrieval failed', error as Error);
    }

    // De-duplicate identical text and cap chunks per document, then fit the context budget.
    const seenHashes = new Set<string>();
    const perDocument = new Map<string, number>();
    const results: RetrievedChunk[] = [];
    const contextParts: string[] = [];
    let contextTokens = 0;
    for (const row of rows) {
      if (results.length >= options.topK) break;
      if (
        seenHashes.has(row.contentHash) ||
        (perDocument.get(row.documentId) ?? 0) >= MAX_PER_DOCUMENT
      )
        continue;
      const citationId = `K${results.length + 1}`;
      const heading = row.headingPath.length
        ? ` › ${row.headingPath.join(' › ')}`
        : '';
      const part = `[${citationId}] ${row.documentTitle}${heading}\n${row.content}`;
      const partTokens = estimateTokens(part);
      if (
        results.length &&
        contextTokens + partTokens > options.maxContextTokens
      )
        break;
      seenHashes.add(row.contentHash);
      perDocument.set(
        row.documentId,
        (perDocument.get(row.documentId) ?? 0) + 1,
      );
      contextParts.push(part);
      contextTokens += partTokens;
      results.push({
        citationId,
        chunkId: row.chunkId,
        documentId: row.documentId,
        documentTitle: row.documentTitle,
        documentVersion: row.documentVersion,
        category: { slug: row.categorySlug, name: row.categoryName },
        headingPath: row.headingPath,
        content: row.content,
        tokenCount: row.tokenCount,
        similarityScore: Math.round(row.score * 10_000) / 10_000,
        keywordRank: row.keywordRank,
        sourceUrl: row.sourceUrl,
        sourcePublic: row.sourcePublic,
      });
    }
    const latencyMs = Date.now() - started;
    let logId: string | null = null;
    try {
      const log = await this.prisma.aiRetrievalLog.create({
        data: {
          source: options.source,
          conversationId: options.conversationId ?? null,
          query: redact(options.query).slice(0, 500),
          searchQuery: redact(searchQuery).slice(0, 800),
          categorySlug: category,
          topK: options.topK,
          minScore: options.minScore,
          hybrid: options.hybrid,
          resultCount: results.length,
          topScore: results.length
            ? Math.max(...results.map((result) => result.similarityScore))
            : null,
          results: results.map((result) => ({
            chunkId: result.chunkId,
            documentId: result.documentId,
            score: result.similarityScore,
            keywordRank: result.keywordRank,
          })) as Prisma.InputJsonValue,
          latencyMs,
          embeddingModel: provider.model,
          embeddingTokens: tokens,
          errorCode,
        },
      });
      logId = log.id;
    } catch (error) {
      this.logger.warn(
        `Could not store retrieval log: ${(error as Error).message}`,
      );
    }
    return {
      query: options.query,
      searchQuery,
      contextual,
      results,
      context: contextParts.join('\n\n'),
      contextTokens,
      latencyMs,
      embedding: { model: provider.model, tokens },
      logId,
      errorCode,
    };
  }
}
