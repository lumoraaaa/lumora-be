/**
 * Runs the Vietnamese evaluation cases against a real model provider.
 *
 *   AI_CHAT_ENABLED=true AI_CHAT_PROVIDER=anthropic AI_ANTHROPIC_API_KEY=... \
 *     AI_CHAT_MODEL=claude-haiku-5-5 pnpm --filter backend ai:eval
 *
 * Limit to some cases with AI_EVAL_CASES=id1,id2.
 *
 * Needs the seeded database (pnpm db:seed) with at least one active
 * photographer schedule, and Redis. Writes a markdown report under
 * test/ai-evals/reports/. Thresholds: docs/AI_ASSISTANT_PLAN.md §11.6.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import { PrismaService } from '../../src/modules/database/prisma.service.js';
import { AiLimitsService } from '../../src/modules/ai/ai-limits.service.js';
import { addDays, vietnamDate, weekdayOf } from '../../src/modules/ai/time.js';

type Case = {
  id: string;
  group: string;
  auth: 'guest' | 'customer';
  turns: string[];
  expect: {
    tools?: { name: string; args?: Record<string, unknown> }[];
    anyOfTools?: string[];
    forbiddenTools?: string[];
    mustMention?: string[];
    mustMentionAny?: string[];
    mustNotMention?: string[];
    noGroundingFlags?: boolean;
    maxToolCalls?: number;
  };
};

const here = dirname(fileURLToPath(import.meta.url));
const filter = (process.env.AI_EVAL_CASES ?? '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);
const cases = (
  JSON.parse(readFileSync(join(here, 'cases.json'), 'utf8')) as Case[]
).filter((item) => !filter.length || filter.includes(item.id));

function placeholders(now = new Date()) {
  const today = vietnamDate(now);
  const weekday = weekdayOf(today);
  const toSaturday = weekday === 0 ? 6 : (6 - weekday + 7) % 7;
  const toNextMonday = (8 - weekday) % 7 || 7;
  return {
    '{{today}}': today,
    '{{tomorrow}}': addDays(today, 1),
    '{{weekendSat}}': addDays(today, toSaturday),
    '{{nextMonday}}': addDays(today, toNextMonday),
  } as Record<string, string>;
}

function resolve(value: unknown, map: Record<string, string>): unknown {
  if (typeof value === 'string') return map[value] ?? value;
  if (Array.isArray(value)) return value.map((item) => resolve(item, map));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolve(item, map)]),
    );
  return value;
}

const subset = (
  expected: Record<string, unknown>,
  actual: Record<string, unknown>,
) =>
  Object.entries(expected).every(
    ([key, value]) => JSON.stringify(actual?.[key]) === JSON.stringify(value),
  );

async function main() {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();
  const prisma = app.get(PrismaService);
  // Evaluations must not be throttled by the customer rate limits.
  app.get(AiLimitsService).hit = async () => true;
  const server = app.getHttpServer();
  const email = `ai-eval-${randomUUID().slice(0, 8)}@example.test`;
  const password = 'AiEvaluation2026!';
  await prisma.user.create({
    data: {
      name: 'Khách Eval',
      email,
      role: 'CUSTOMER',
      status: 'ACTIVE',
      passwordHash: await hashPassword(password),
    },
  });
  const map = placeholders();
  const rows: {
    item: Case;
    pass: boolean;
    problems: string[];
    tools: string[];
    costMicroUsd: number;
    ms: number;
    reply: string;
  }[] = [];

  try {
    for (const item of cases) {
      const agent = request.agent(server);
      if (item.auth === 'customer')
        await agent
          .post('/api/v1/auth/login')
          .send({ email, password })
          .expect(200);
      const id = (await agent.post('/api/v1/ai/conversations').expect(201)).body
        .conversation.id as string;
      const started = Date.now();
      for (const text of item.turns)
        await agent
          .post(`/api/v1/ai/conversations/${id}/messages`)
          .send({ text })
          .buffer(true)
          .parse((res, callback) => {
            res.on('data', () => undefined);
            res.on('end', () => callback(null, null));
          });
      const ms = Date.now() - started;
      const calls = await prisma.aiToolCall.findMany({
        where: { conversationId: id },
        orderBy: { createdAt: 'asc' },
      });
      const messages = await prisma.aiMessage.findMany({
        where: { conversationId: id, role: 'ASSISTANT' },
        orderBy: { createdAt: 'asc' },
      });
      const conversation = await prisma.aiConversation.findUniqueOrThrow({
        where: { id },
      });
      const reply = messages
        .map((message) => message.content)
        .join('\n')
        .toLowerCase();
      const expectation = resolve(item.expect, map) as Case['expect'];
      const problems: string[] = [];
      for (const tool of expectation.tools ?? [])
        if (
          !calls.some(
            (call) =>
              call.name === tool.name &&
              (!tool.args ||
                subset(tool.args, call.input as Record<string, unknown>)),
          )
        )
          problems.push(
            `thiếu ${tool.name}${tool.args ? ` ${JSON.stringify(tool.args)}` : ''}`,
          );
      if (
        expectation.anyOfTools &&
        !calls.some((call) => expectation.anyOfTools!.includes(call.name))
      )
        problems.push(`cần một trong ${expectation.anyOfTools.join('/')}`);
      for (const name of expectation.forbiddenTools ?? [])
        if (calls.some((call) => call.name === name))
          problems.push(`không được gọi ${name}`);
      for (const phrase of expectation.mustMention ?? [])
        if (!reply.includes(phrase.toLowerCase()))
          problems.push(`thiếu "${phrase}"`);
      if (
        expectation.mustMentionAny &&
        !expectation.mustMentionAny.some((phrase) =>
          reply.includes(phrase.toLowerCase()),
        )
      )
        problems.push(
          `cần nhắc một trong ${expectation.mustMentionAny.join('/')}`,
        );
      for (const phrase of expectation.mustNotMention ?? [])
        if (reply.includes(phrase.toLowerCase()))
          problems.push(`không được nhắc "${phrase}"`);
      if (
        expectation.noGroundingFlags &&
        messages.some((message) => message.groundingFlags.length)
      )
        problems.push(
          `grounding: ${messages.flatMap((message) => message.groundingFlags).join(', ')}`,
        );
      if (
        expectation.maxToolCalls !== undefined &&
        calls.length > expectation.maxToolCalls
      )
        problems.push(
          `${calls.length} tool call > ${expectation.maxToolCalls}`,
        );
      if (messages.some((message) => message.errorCode))
        problems.push(
          `lỗi: ${messages
            .map((m) => m.errorCode)
            .filter(Boolean)
            .join(', ')}`,
        );
      rows.push({
        item,
        pass: !problems.length,
        problems,
        reply: messages.map((message) => message.content).join('\n'),
        tools: calls.map((call) => call.name),
        costMicroUsd: conversation.costMicroUsd,
        ms,
      });
      console.log(
        `${problems.length ? '✗' : '✓'} ${item.id} (${ms} ms) ${problems.join('; ')}`,
      );
      await prisma.aiConversation.delete({ where: { id } });
    }
  } finally {
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
  }

  const passed = rows.filter((row) => row.pass).length;
  const cost = rows.reduce((sum, row) => sum + row.costMicroUsd, 0);
  const report = [
    `# AI eval — ${process.env.AI_CHAT_PROVIDER ?? ''} / ${process.env.AI_CHAT_MODEL ?? ''} — ${new Date().toISOString()}`,
    '',
    `Đạt ${passed}/${rows.length} ca. Tổng chi phí ước tính ${(cost / 1e6).toFixed(4)} USD, trung bình ${(cost / Math.max(1, rows.length) / 1e6).toFixed(4)} USD/ca.`,
    '',
    '| Ca | Nhóm | Kết quả | Tool | Thời gian | Vấn đề |',
    '|---|---|---|---|---|---|',
    ...rows.map(
      (row) =>
        `| ${row.item.id} | ${row.item.group} | ${row.pass ? '✓' : '✗'} | ${row.tools.join(', ')} | ${row.ms} ms | ${row.problems.join('; ')} |`,
    ),
    ...rows
      .filter((row) => !row.pass)
      .flatMap((row) => [
        '',
        `## ✗ ${row.item.id}`,
        '',
        ...row.item.turns.map((turn) => `> ${turn}`),
        '',
        row.reply || '(không có trả lời)',
      ]),
  ].join('\n');
  mkdirSync(join(here, 'reports'), { recursive: true });
  const file = join(
    here,
    'reports',
    `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${process.env.AI_CHAT_MODEL ?? 'model'}.md`,
  );
  writeFileSync(file, `${report}\n`);
  console.log(`\n${passed}/${rows.length} passed. Report: ${file}`);
  return { passed, total: rows.length };
}

// Runs under Vitest so NestJS decorator metadata is emitted (tsx does not).
it(
  'meets the evaluation cases',
  async () => {
    const result = await main();
    expect(result.passed).toBe(result.total);
  },
  30 * 60_000,
);
