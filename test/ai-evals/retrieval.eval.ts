/**
 * Retrieval evaluation on the real Lumora knowledge base.
 *
 *   pnpm --filter backend ai:eval:retrieval
 *
 * Uses the configured embedding provider (AI_EMBEDDING_PROVIDER / model).
 * Before running: pnpm db:seed:articles (optional), pnpm db:seed:knowledge.
 * The runner syncs website knowledge, seeds the handbook and indexes pending
 * versions itself. AI_EVAL_RETRIEVAL_CASES picks the dataset file in this folder
 * (default retrieval-cases.json; the full Lumora set is
 * retrieval-cases-lumora.json). A relevant document is named by a key of
 * `documents` (title or sourceRef) or directly by its sourceRef.
 *
 * Metrics (answerable cases, i.e. `relevant` not empty):
 * - Recall@K: share of cases with at least one relevant document in the top K.
 * - MRR: mean of 1 / rank of the first relevant document (0 if none).
 * Unanswerable cases (`relevant: []`): correct when nothing passes the threshold.
 * Writes test/ai-evals/reports/retrieval-<model>-<time>.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/modules/database/prisma.service.js';
import { EmbeddingService } from '../../src/modules/ai/knowledge/embeddings/embedding.service.js';
import { KnowledgeIndexerService } from '../../src/modules/ai/knowledge/knowledge-indexer.service.js';
import { KnowledgeRetrievalService } from '../../src/modules/ai/knowledge/knowledge-retrieval.service.js';
import { syncWebsiteKnowledge } from '../../src/modules/ai/knowledge/website-sync.js';
import { seedHandbook } from '../../prisma/knowledge/handbook.js';

type Case = {
  id: string;
  type: string;
  query: string;
  history?: string[];
  relevant: string[];
  note?: string;
};
type Dataset = { documents?: Record<string, string>; cases: Case[] };

const here = dirname(fileURLToPath(import.meta.url));
const casesFile = process.env.AI_EVAL_RETRIEVAL_CASES || 'retrieval-cases.json';
const dataset = JSON.parse(
  readFileSync(join(here, casesFile), 'utf8'),
) as Dataset;
const documentRefs = [
  ...new Set([
    ...Object.keys(dataset.documents ?? {}),
    ...dataset.cases.flatMap((item) => item.relevant),
  ]),
];
const TOP_K = 5;
const THRESHOLDS = (
  process.env.AI_EVAL_THRESHOLDS ?? '0.1,0.15,0.2,0.25,0.3,0.35,0.4,0.5'
)
  .split(',')
  .map(Number);

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length
    ? sorted[
        Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
      ]
    : 0;
};
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

it(
  'measures retrieval quality on the Lumora knowledge base',
  async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    const prisma = app.get(PrismaService);
    const retrieval = app.get(KnowledgeRetrievalService);
    const embedding = app.get(EmbeddingService).describe();
    try {
      const sync = await syncWebsiteKnowledge(prisma as never);
      const handbook = await seedHandbook(prisma as never);
      while ((await app.get(KnowledgeIndexerService).runOnce()) > 0);
      const titles = await prisma.aiKnowledgeDocument.findMany({
        where: { status: 'PUBLISHED', activeVersionId: { not: null } },
        select: { id: true, title: true, sourceRef: true },
      });
      const idByKey = new Map<string, string>();
      for (const key of documentRefs) {
        const ref = dataset.documents?.[key] ?? key;
        const found = titles.find(
          (row) => row.sourceRef === ref || row.title === ref,
        );
        if (found) idByKey.set(key, found.id);
      }
      const missingDocs = documentRefs.filter((key) => !idByKey.has(key));

      // Raw retrieval at threshold -1 (everything), then threshold sweeps offline.
      type Run = {
        item: Case;
        hybrid: boolean;
        latencyMs: number;
        ranked: {
          documentId: string;
          score: number;
          keywordRank: number | null;
        }[];
      };
      const runs: Run[] = [];
      for (const hybrid of [false, true])
        for (const item of dataset.cases) {
          const result = await retrieval.search({
            query: item.query,
            history: item.history,
            topK: 20,
            minScore: -1,
            hybrid,
            maxContextTokens: 100_000,
            source: 'EVAL',
          });
          runs.push({
            item,
            hybrid,
            latencyMs: result.latencyMs,
            ranked: result.results.map((row) => ({
              documentId: row.documentId,
              score: row.similarityScore,
              keywordRank: row.keywordRank,
            })),
          });
        }

      const evaluate = (hybrid: boolean, threshold: number) => {
        const rows = runs.filter((run) => run.hybrid === hybrid);
        const detail = rows.map((run) => {
          // Same admission rule as KnowledgeRetrievalService.
          const admitted = run.ranked
            .filter((row) => row.score >= threshold)
            .slice(0, TOP_K);
          const relevantIds = run.item.relevant
            .map((key) => idByKey.get(key))
            .filter(Boolean) as string[];
          const rank = admitted.findIndex((row) =>
            relevantIds.includes(row.documentId),
          );
          return {
            run,
            admitted,
            answerable: run.item.relevant.length > 0,
            hit: rank >= 0,
            reciprocal: rank >= 0 ? 1 / (rank + 1) : 0,
            rejected: admitted.length === 0,
          };
        });
        const answerable = detail.filter((row) => row.answerable);
        const unanswerable = detail.filter((row) => !row.answerable);
        return {
          hybrid,
          threshold,
          recall:
            answerable.filter((row) => row.hit).length / answerable.length,
          recall1:
            answerable.filter((row) => row.reciprocal === 1).length /
            answerable.length,
          mrr:
            answerable.reduce((sum, row) => sum + row.reciprocal, 0) /
            answerable.length,
          rejection: unanswerable.length
            ? unanswerable.filter((row) => row.rejected).length /
              unanswerable.length
            : 1,
          emptyAnswerable: answerable.filter((row) => row.rejected).length,
          detail,
        };
      };
      const grid = [false, true].flatMap((hybrid) =>
        THRESHOLDS.map((threshold) => evaluate(hybrid, threshold)),
      );
      // Balanced score: answerable recall and correct rejections weigh the same.
      const best = [...grid].sort(
        (a, b) =>
          b.recall + b.rejection - (a.recall + a.rejection) || b.mrr - a.mrr,
      )[0];
      const latencies = runs.map((run) => run.latencyMs);
      const types = [...new Set(dataset.cases.map((item) => item.type))];

      const lines = [
        `# Đánh giá retrieval — ${embedding.provider} / ${embedding.model} (${embedding.dimensions} chiều)`,
        '',
        `Thời điểm: ${new Date().toISOString()} · ${dataset.cases.length} câu hỏi (${dataset.cases.filter((c) => c.relevant.length).length} có đáp án trong tri thức, ${dataset.cases.filter((c) => !c.relevant.length).length} không có) · Top K = ${TOP_K}.`,
        `Bộ câu hỏi: ${casesFile}. Tri thức: ${titles.length} tài liệu đã lập chỉ mục (đồng bộ: ${JSON.stringify(sync)}; handbook: ${handbook.total} tài liệu).${missingDocs.length ? ` Thiếu trong DB: ${missingDocs.join(', ')}.` : ''}`,
        embedding.semantic
          ? ''
          : '> Provider `local` là embedding từ vựng (hash n-gram), không hiểu ngữ nghĩa. Kết quả dưới đây là mốc tối thiểu, không đại diện cho embedding ngữ nghĩa như text-embedding-3-small.',
        '',
        '## Quét ngưỡng',
        '',
        '| Hybrid | Ngưỡng cosine | Recall@5 | Recall@1 | MRR | Từ chối đúng (ngoài tri thức) | Câu có đáp án nhưng trả rỗng |',
        '|---|---|---|---|---|---|---|',
        ...grid.map(
          (row) =>
            `| ${row.hybrid ? 'có' : 'không'} | ${row.threshold} | ${pct(row.recall)} | ${pct(row.recall1)} | ${row.mrr.toFixed(3)} | ${pct(row.rejection)} | ${row.emptyAnswerable} |${row === best ? ' ← cân bằng tốt nhất' : ''}`,
        ),
        '',
        `## Theo nhóm câu hỏi (hybrid ${best.hybrid ? 'có' : 'không'}, ngưỡng ${best.threshold})`,
        '',
        '| Nhóm | Số câu | Recall@5 / từ chối đúng | MRR |',
        '|---|---|---|---|',
        ...types.map((type) => {
          const rows = best.detail.filter((row) => row.run.item.type === type);
          const answerable = rows.filter((row) => row.answerable);
          const metric = answerable.length
            ? `${pct(answerable.filter((row) => row.hit).length / answerable.length)} recall`
            : `${pct(rows.filter((row) => row.rejected).length / rows.length)} từ chối đúng`;
          const mrr = answerable.length
            ? (
                answerable.reduce((sum, row) => sum + row.reciprocal, 0) /
                answerable.length
              ).toFixed(3)
            : '—';
          return `| ${type} | ${rows.length} | ${metric} | ${mrr} |`;
        }),
        '',
        `## Độ trễ retrieval (embedding câu hỏi + truy vấn pgvector, ${runs.length} lượt)`,
        '',
        `p50 ${percentile(latencies, 50)} ms · p95 ${percentile(latencies, 95)} ms · max ${Math.max(...latencies)} ms`,
        '',
        '## Chi tiết từng câu (cấu hình cân bằng tốt nhất)',
        '',
        '| Câu | Nhóm | Kết quả | Top-1 (điểm) | Ghi chú |',
        '|---|---|---|---|---|',
        ...best.detail.map((row) => {
          const top = row.admitted[0];
          const title = top
            ? (titles.find((t) => t.id === top.documentId)?.title ??
              top.documentId)
            : '—';
          const ok = row.answerable
            ? row.hit
              ? '✓'
              : '✗'
            : row.rejected
              ? '✓ (rỗng)'
              : '✗ (trả về tài liệu)';
          return `| ${row.run.item.id}: ${row.run.item.query.replace(/\|/g, '/')} | ${row.run.item.type} | ${ok} | ${top ? `${title} (${top.score.toFixed(3)})` : '—'} | ${row.run.item.note ?? ''} |`;
        }),
      ];
      mkdirSync(join(here, 'reports'), { recursive: true });
      const file = join(
        here,
        'reports',
        `retrieval-${embedding.model}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`,
      );
      writeFileSync(file, `${lines.join('\n')}\n`);
      console.log(lines.slice(0, 40).join('\n'));
      console.log(`\nReport: ${file}`);
      expect(titles.length).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  },
  30 * 60_000,
);
