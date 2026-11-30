import { HttpException, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type {
  ToolContext,
  ToolDefinition,
  ToolErrorCode,
  ToolResult,
} from '../ai.types.js';
import type { LlmToolSpec } from '../providers/llm-provider.js';
import { AvailabilityTools } from './availability.tools.js';
import { CatalogTools } from './catalog.tools.js';
import { KnowledgeTools } from './knowledge.tools.js';
import { StudioTools } from './studio.tools.js';

const TOOL_TIMEOUT_MS = 8_000;
/** Upper bound of JSON handed back to the model per tool call. */
const MAX_OUTPUT_CHARS = 12_000;

export type ToolOutcome = {
  result: ToolResult;
  status: 'SUCCESS' | 'ERROR' | 'DENIED' | 'TIMEOUT';
  durationMs: number;
  input: unknown;
};

function fail(
  code: ToolErrorCode,
  message: string,
  retryable = false,
): ToolResult {
  return { ok: false, error: { code, message, retryable } };
}

/** Maps service exceptions to tool errors, keeping their Vietnamese messages. */
export function toToolError(error: unknown): ToolResult {
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const body = error.getResponse();
    const message =
      typeof body === 'object' &&
      body !== null &&
      typeof (body as { message?: unknown }).message === 'string'
        ? (body as { message: string }).message
        : error.message;
    if (status === 404) return fail('NOT_FOUND', message, true);
    if (status === 401)
      return fail(
        'UNAUTHENTICATED',
        'Khách cần đăng nhập để dùng chức năng này.',
      );
    if (status === 403) return fail('FORBIDDEN', 'Không có quyền thực hiện.');
    if (status === 400) return fail('POLICY_BLOCKED', message, true);
    if (status === 409)
      return fail(
        'POLICY_BLOCKED',
        message.replace(/^SLOT_TAKEN:\s*/, ''),
        true,
      );
  }
  return fail('INTERNAL', 'Hệ thống tạm thời không lấy được dữ liệu.', true);
}

@Injectable()
export class ToolRegistry {
  private readonly logger = new Logger(ToolRegistry.name);
  private readonly tools: Map<string, ToolDefinition>;

  constructor(
    catalog: CatalogTools,
    studio: StudioTools,
    availability: AvailabilityTools,
    knowledge: KnowledgeTools,
  ) {
    const all = [
      ...catalog.definitions(),
      ...studio.definitions(),
      ...availability.definitions(catalog, studio),
      ...knowledge.definitions(),
    ];
    this.tools = new Map(all.map((tool) => [tool.name, tool]));
  }

  get(name: string) {
    return this.tools.get(name);
  }

  /** Tools the current caller may use; guests never see customer tools. */
  available(context: Pick<ToolContext, 'user'>): ToolDefinition[] {
    const customer = context.user?.role === 'CUSTOMER';
    return [...this.tools.values()].filter(
      (tool) => tool.audience === 'public' || customer,
    );
  }

  specs(tools: ToolDefinition[]): LlmToolSpec[] {
    return tools.map((tool) => {
      const { $schema: _schema, ...schema } = z.toJSONSchema(tool.schema, {
        io: 'input',
      }) as Record<string, unknown>;
      return {
        name: tool.name,
        description: tool.description,
        inputSchema: schema,
      };
    });
  }

  async execute(
    name: string,
    rawInput: unknown,
    context: ToolContext,
  ): Promise<ToolOutcome> {
    const started = Date.now();
    const done = (
      result: ToolResult,
      status: ToolOutcome['status'],
      input: unknown = rawInput,
    ): ToolOutcome => ({
      result: trimResult(result),
      status,
      durationMs: Date.now() - started,
      input,
    });
    const tool = this.tools.get(name);
    if (!tool)
      return done(
        fail('VALIDATION', `Công cụ ${name} không tồn tại.`),
        'DENIED',
      );
    if (tool.audience === 'customer' && context.user?.role !== 'CUSTOMER')
      return done(
        fail(
          'UNAUTHENTICATED',
          'Khách cần đăng nhập tài khoản khách hàng để dùng chức năng này.',
        ),
        'DENIED',
      );
    const parsed = tool.schema.safeParse(rawInput ?? {});
    if (!parsed.success)
      return done(
        fail(
          'VALIDATION',
          `Tham số không hợp lệ: ${parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; ')}`,
          true,
        ),
        'ERROR',
      );
    let timer: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        tool.run(parsed.data, context),
        new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), TOOL_TIMEOUT_MS);
        }),
      ]);
      if (result === 'timeout')
        return done(
          fail('TIMEOUT', 'Tra cứu mất quá nhiều thời gian.', true),
          'TIMEOUT',
          parsed.data,
        );
      return done(result, result.ok ? 'SUCCESS' : 'ERROR', parsed.data);
    } catch (error) {
      if (!(error instanceof HttpException))
        this.logger.error(`Tool ${name} failed`, error as Error);
      return done(toToolError(error), 'ERROR', parsed.data);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

function trimResult(result: ToolResult): ToolResult {
  if (!result.ok) return result;
  const text = JSON.stringify(result.data);
  if (text.length <= MAX_OUTPUT_CHARS) return result;
  return {
    ...result,
    data: { truncated: true, preview: text.slice(0, MAX_OUTPUT_CHARS) },
  };
}
