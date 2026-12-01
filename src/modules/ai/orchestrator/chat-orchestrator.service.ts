import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { aiConfig } from '../../../config/ai.config.js';
import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { AiLimitsService } from '../ai-limits.service.js';
import { AiSettingsService } from '../ai-settings.service.js';
import type {
  AiRuntimeSettings,
  ChatStreamEvent,
  ConversationState,
  ToolContext,
  TurnScratch,
  UiBlock,
} from '../ai.types.js';
import {
  LlmProviderError,
  type LlmContent,
  type LlmMessage,
  type LlmUsage,
} from '../providers/llm-provider.js';
import { estimateCostMicroUsd, readModelPrices } from '../providers/pricing.js';
import { buildDateContext, type OpeningHours } from '../time.js';
import { StudioTools } from '../tools/studio.tools.js';
import { ToolRegistry } from '../tools/tool-registry.js';
import {
  applyCitations,
  groundingFlags,
  needsKnowledge,
  QuickReplyFilter,
  redact,
} from './guards.js';
import {
  isInScope,
  scopeRefusal,
  ScopeTagParser,
  type ScopeCategory,
} from './scope.js';
import { dynamicSystemPrompt, stableSystemPrompt } from './system-prompt.js';

type Conversation = {
  id: string;
  userId: string | null;
  state: Prisma.JsonValue | null;
  costMicroUsd: number;
  userTurnCount: number;
  channel?: 'WEB' | 'PLAYGROUND';
};

export type TurnInput = {
  conversation: Conversation;
  user?: AuthUser;
  text: string;
  emit: (event: ChatStreamEvent) => void;
  signal: AbortSignal;
};

/** How many past turns keep their full tool results in the context. */
const FULL_TOOL_RESULT_TURNS = 3;
const MAX_UI_BLOCKS_PER_TURN = 4;
/** Rough token estimate; Vietnamese text averages ~3 characters per token. */
const estimateTokens = (value: unknown) =>
  Math.ceil(JSON.stringify(value).length / 3);

/** Providers expect alternating roles; join neighbours with the same role. */
export function mergeRoles(messages: LlmMessage[]): LlmMessage[] {
  const merged: LlmMessage[] = [];
  for (const message of messages) {
    const last = merged.at(-1);
    if (last && last.role === message.role)
      last.content = [...last.content, ...message.content];
    else merged.push({ role: message.role, content: [...message.content] });
  }
  return merged;
}

const emptyUsage = (): LlmUsage => ({
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  cacheWriteTokens: 0,
});

export const FALLBACK_BLOCKS: UiBlock[] = [
  {
    v: 1,
    type: 'actions',
    items: [
      { kind: 'OPEN_PAGE', label: 'Xem các gói chụp', href: '/services' },
      { kind: 'OPEN_PAGE', label: 'Đặt lịch', href: '/booking' },
    ],
  },
];

@Injectable()
export class ChatOrchestrator {
  private readonly logger = new Logger(ChatOrchestrator.name);

  constructor(
    @Inject(aiConfig.KEY) private readonly ai: ConfigType<typeof aiConfig>,
    private readonly prisma: PrismaService,
    private readonly settingsService: AiSettingsService,
    private readonly limits: AiLimitsService,
    private readonly tools: ToolRegistry,
    private readonly studio: StudioTools,
  ) {}

  /** Blocks shown when the model cannot answer: links plus studio contacts. */
  async fallbackBlocks(): Promise<UiBlock[]> {
    try {
      const studio = await this.studio.info();
      return [
        ...FALLBACK_BLOCKS,
        {
          v: 1,
          type: 'human_support',
          contactPhone: studio.contactPhone ?? null,
          contactEmail: studio.contactEmail ?? null,
          address: studio.address ?? null,
          supportUrl: null,
          loginUrl: null,
        },
      ];
    } catch {
      return FALLBACK_BLOCKS;
    }
  }

  /** Why the assistant cannot take a turn right now, or null if it can. */
  async unavailableReason(
    settings: AiRuntimeSettings,
    conversation: Conversation,
    signedIn: boolean,
  ): Promise<{ code: string; message: string } | null> {
    const provider = this.settingsService.provider(settings.provider);
    if (!settings.enabled || !provider?.configured)
      return {
        code: 'AI_UNAVAILABLE',
        message:
          'Trợ lý đang tạm nghỉ. Bạn vẫn có thể xem gói chụp hoặc liên hệ studio.',
      };
    if (!signedIn && !settings.guestEnabled)
      return {
        code: 'LOGIN_REQUIRED',
        message: 'Vui lòng đăng nhập để trò chuyện với trợ lý.',
      };
    if (conversation.userTurnCount >= settings.maxUserTurns)
      return {
        code: 'TURN_LIMIT',
        message:
          'Cuộc trò chuyện đã khá dài. Hãy bắt đầu cuộc trò chuyện mới nhé.',
      };
    if (conversation.costMicroUsd >= settings.conversationBudgetMicroUsd)
      return {
        code: 'BUDGET_EXCEEDED',
        message:
          'Cuộc trò chuyện đã đạt giới hạn. Hãy bắt đầu cuộc trò chuyện mới hoặc liên hệ studio.',
      };
    if ((await this.limits.spentToday()) >= settings.dailyBudgetMicroUsd)
      return {
        code: 'BUDGET_EXCEEDED',
        message:
          'Trợ lý đang tạm nghỉ. Bạn vẫn có thể xem gói chụp hoặc liên hệ studio.',
      };
    return null;
  }

  async runTurn(input: TurnInput): Promise<void> {
    const { conversation, user, emit } = input;
    const started = Date.now();
    const now = new Date();
    const settings = await this.settingsService.get();
    const messageId = randomUUID();
    const userMessageId = randomUUID();
    const userText = input.text.trim();

    await this.prisma.$transaction([
      this.prisma.aiMessage.create({
        data: {
          id: userMessageId,
          conversationId: conversation.id,
          role: 'USER',
          content: redact(userText),
        },
      }),
      this.prisma.aiConversation.update({
        where: { id: conversation.id },
        data: { userTurnCount: { increment: 1 }, lastMessageAt: now },
      }),
    ]);

    const blocked = await this.unavailableReason(
      settings,
      conversation,
      Boolean(user),
    );
    if (blocked) {
      const fallback = await this.fallbackBlocks();
      emit({
        type: 'error',
        code: blocked.code,
        message: blocked.message,
        fallback,
      });
      await this.prisma.aiMessage.create({
        data: {
          id: messageId,
          conversationId: conversation.id,
          role: 'ASSISTANT',
          content: blocked.message,
          uiBlocks: fallback as unknown as Prisma.InputJsonValue,
          errorCode: blocked.code,
        },
      });
      return;
    }

    const provider = this.settingsService.provider(settings.provider)!;
    const prices = readModelPrices(settings.modelPricing);
    const history = await this.history(
      conversation.id,
      settings.maxContextTokens,
    );
    const persona = settings.activePromptVersionId
      ? (
          await this.prisma.aiPromptVersion.findUnique({
            where: { id: settings.activePromptVersionId },
          })
        )?.content
      : null;
    const studio = await this.studio.info();
    let state = (conversation.state ?? {}) as ConversationState;
    const available = this.tools.available({ user });
    const specs = this.tools.specs(available);
    const customerHistory = await this.customerMessages(conversation.id);
    const scratch: TurnScratch = { sources: new Map(), nextCitation: 0 };
    // Policy and process questions must be answered from the knowledge base.
    // The first call is asked (not forced) to search, so it can still tag the
    // scope; a reply that skipped the search is discarded and retried forced.
    const knowledgeIntent =
      needsKnowledge(userText) &&
      available.some((tool) => tool.name === 'search_studio_knowledge');
    const succeededTools = new Set<string>();

    const turn: LlmMessage[] = [
      { role: 'user', content: [{ type: 'text', text: userText }] },
    ];
    const usage = emptyUsage();
    let cost = 0;
    const filter = new QuickReplyFilter();
    const blocks: UiBlock[] = [];
    const toolLogs: Prisma.AiToolCallCreateManyInput[] = [];
    const turnToolOutputs: unknown[] = [];
    let toolCalls = 0;
    let finishReason = 'end';
    let errorCode: string | null = null;
    // Scope verdict for this message, taken from the first reply's tag before
    // any text is shown or any tool runs.
    const scope = {
      decided: false,
      category: null as ScopeCategory | null,
      refused: false,
    };
    const decideScope = (category: ScopeCategory | null) => {
      scope.decided = true;
      scope.category = category;
      scope.refused = !isInScope(settings.scopeStrictness, category);
      return !scope.refused;
    };
    const show = (value: string) => {
      const visible = filter.push(value);
      if (visible) emit({ type: 'text.delta', text: visible });
    };
    let forceKnowledge = false;

    emit({ type: 'message.start', messageId });
    try {
      for (let call = 0; call < settings.maxModelCallsPerTurn; call += 1) {
        const finalCall =
          call === settings.maxModelCallsPerTurn - 1 ||
          toolCalls >= settings.maxToolCallsPerTurn;
        const stop = new AbortController();
        const signal = AbortSignal.any([
          input.signal,
          stop.signal,
          AbortSignal.timeout(this.ai.AI_CHAT_REQUEST_TIMEOUT_MS),
        ]);
        const assistant: LlmContent[] = [];
        let text = '';
        let raw = '';
        let streamed = false;
        const calls: { id: string; name: string; input: unknown }[] = [];
        const tags = new ScopeTagParser();
        const forced = forceKnowledge;
        forceKnowledge = false;
        // A policy question's first reply is held until we know it searched.
        const holdReply = knowledgeIntent && !scope.decided;
        let held = '';
        const request = {
          model: settings.model,
          system: {
            stable: stableSystemPrompt(persona, settings.scopeStrictness),
            dynamic: dynamicSystemPrompt({
              dateContext: buildDateContext(
                now,
                studio.openingHours as OpeningHours,
              ),
              userName: user?.name,
              signedIn: Boolean(user),
              state,
              finalCall,
              knowledgeHint: knowledgeIntent && !forced,
            }),
          },
          messages: mergeRoles([...history, ...turn]),
          tools: specs,
          ...(forced
            ? { toolChoice: { name: 'search_studio_knowledge' } }
            : {}),
          maxOutputTokens: settings.maxOutputTokens,
          temperature: settings.temperature,
          signal,
        };
        for await (const event of provider.stream(request)) {
          if (event.type === 'text_delta') {
            raw += event.text;
            const passed = tags.push(event.text);
            if (passed === null) continue;
            if (!scope.decided && !decideScope(tags.category)) break;
            text += passed;
            if (holdReply) held += passed;
            else show(passed);
          } else if (event.type === 'tool_call') {
            tags.assume('STUDIO');
            if (!scope.decided && !decideScope(tags.category)) break;
            calls.push(event);
          } else {
            streamed = true;
            finishReason = event.finishReason;
            for (const key of Object.keys(usage) as (keyof LlmUsage)[])
              usage[key] += event.usage[key];
            const spent = estimateCostMicroUsd(
              event.usage,
              prices[settings.model],
            );
            cost += spent;
            await this.limits.addCost(spent);
          }
        }
        if (scope.refused) {
          // Stop generating at once; the provider never reports usage for a
          // cancelled stream, so charge an estimate.
          stop.abort();
          if (!streamed) {
            const estimate = {
              ...emptyUsage(),
              inputTokens: estimateTokens([request.system, request.messages]),
              outputTokens: estimateTokens(raw),
            };
            usage.inputTokens += estimate.inputTokens;
            usage.outputTokens += estimate.outputTokens;
            const spent = estimateCostMicroUsd(
              estimate,
              prices[settings.model],
            );
            cost += spent;
            await this.limits.addCost(spent);
          }
          break;
        }
        const rest = tags.end();
        if (rest) {
          if (!scope.decided) decideScope(null);
          text += rest;
          if (holdReply) held += rest;
          else show(rest);
        }
        if (!scope.decided) decideScope(tags.category);
        if (holdReply) {
          const lookedUp =
            scope.category === 'STUDIO' ||
            scope.category === 'PHOTOGRAPHY' ||
            scope.category === null;
          if (lookedUp && !calls.length && !finalCall) {
            // Answered a policy question from memory: ask again, forced.
            forceKnowledge = true;
            continue;
          }
          if (held) show(held);
        }
        // Keep the tag in the transcript so later turns follow the format.
        if (raw) assistant.push({ type: 'text', text: raw });
        if (!calls.length || finalCall) {
          if (calls.length)
            this.logger.warn(
              `Ignored ${calls.length} tool call(s) after the limit`,
            );
          if (text || !calls.length) {
            if (assistant.length)
              turn.push({ role: 'assistant', content: assistant });
            break;
          }
          // The model insisted on tools at the limit; answer from what we have.
          const notice =
            'Mình đã tra cứu khá nhiều cho câu hỏi này. Bạn xem các thẻ bên dưới, hoặc hỏi mình cụ thể hơn nhé.';
          emit({ type: 'text.delta', text: notice });
          filter.push(notice);
          turn.push({
            role: 'assistant',
            content: [{ type: 'text', text: notice }],
          });
          break;
        }
        // Separate the pre-tool text from the next answer in the widget.
        const tail = filter.end();
        if (tail) emit({ type: 'text.delta', text: tail });
        if (text) {
          filter.push('\n\n');
          emit({ type: 'text.delta', text: '\n\n' });
        }

        for (const item of calls)
          assistant.push({
            type: 'tool_call',
            id: item.id,
            name: item.name,
            input: item.input,
          });
        turn.push({ role: 'assistant', content: assistant });

        const context: ToolContext = {
          user,
          conversationId: conversation.id,
          now,
          settings,
          state,
          history: customerHistory,
          channel: conversation.channel ?? 'WEB',
          turn: scratch,
        };
        const results = await Promise.all(
          calls.map(async (item) => {
            toolCalls += 1;
            const tool = this.tools.get(item.name);
            const label = tool?.label ?? 'Đang tra cứu…';
            if (toolCalls > settings.maxToolCallsPerTurn) {
              return {
                item,
                outcome: {
                  result: {
                    ok: false as const,
                    error: {
                      code: 'LIMIT_REACHED' as const,
                      message: 'Đã đạt giới hạn tra cứu cho câu hỏi này.',
                      retryable: false,
                    },
                  },
                  status: 'DENIED' as const,
                  durationMs: 0,
                  input: item.input,
                },
              };
            }
            emit({
              type: 'tool.status',
              name: item.name,
              label,
              state: 'running',
            });
            const outcome = await this.tools.execute(
              item.name,
              item.input,
              context,
            );
            emit({
              type: 'tool.status',
              name: item.name,
              label,
              state: outcome.result.ok ? 'done' : 'error',
            });
            if (outcome.result.ok) succeededTools.add(item.name);
            return { item, outcome };
          }),
        );
        const toolResults: LlmContent[] = [];
        for (const { item, outcome } of results) {
          const { ui, ...forModel } = outcome.result;
          toolResults.push({
            type: 'tool_result',
            toolCallId: item.id,
            output: forModel,
            isError: !outcome.result.ok,
          });
          turnToolOutputs.push(forModel);
          toolLogs.push({
            conversationId: conversation.id,
            messageId,
            name: item.name,
            input: (outcome.input ?? {}) as Prisma.InputJsonValue,
            output: forModel as unknown as Prisma.InputJsonValue,
            status: outcome.status,
            errorCode: outcome.result.ok ? null : outcome.result.error.code,
            durationMs: outcome.durationMs,
          });
          const tool = this.tools.get(item.name);
          if (tool?.updateState && outcome.result.ok)
            state = tool.updateState(outcome.input, outcome.result, state);
          for (const block of ui ?? []) {
            if (blocks.length >= MAX_UI_BLOCKS_PER_TURN) break;
            blocks.push(block);
            emit({ type: 'ui.block', block });
          }
        }
        turn.push({ role: 'user', content: toolResults });
      }
    } catch (error) {
      errorCode =
        error instanceof LlmProviderError
          ? error.code
          : input.signal.aborted
            ? 'CLIENT_ABORTED'
            : 'INTERNAL';
      if (!(error instanceof LlmProviderError) && !input.signal.aborted)
        this.logger.error('Assistant turn failed', error as Error);
      finishReason = 'error';
    }

    if (scope.refused) {
      await this.refuseOutOfScope({
        conversationId: conversation.id,
        messageId,
        userMessageId,
        category: scope.category!,
        settings,
        state,
        usage,
        cost,
        latencyMs: Date.now() - started,
        emit,
      });
      return;
    }

    const tail = filter.end();
    if (tail) emit({ type: 'text.delta', text: tail });
    // Keep only citations of passages retrieved in this turn.
    const cited = applyCitations(filter.text, scratch.sources);
    let reply = cited.text;

    const flags = reply
      ? groundingFlags({
          reply,
          sources: [
            userText,
            ...turnToolOutputs,
            ...this.historySources(history),
          ],
          executedAction: false,
        })
      : [];
    if (cited.invalid.length)
      flags.push(`INVALID_CITATION:${cited.invalid.slice(0, 3).join(',')}`);
    if (
      reply &&
      !errorCode &&
      needsKnowledge(userText) &&
      !succeededTools.has('search_studio_knowledge') &&
      !succeededTools.has('get_studio_info')
    )
      flags.push('POLICY_WITHOUT_RETRIEVAL');
    if (reply && !errorCode && scratch.sources.size) {
      const block = cited.sourcesBlock;
      if (block) {
        blocks.push(block);
        emit({ type: 'ui.block', block });
      }
    }
    if (
      flags.some(
        (flag) =>
          flag.startsWith('UNGROUNDED_AMOUNT') ||
          flag === 'UNEXECUTED_ACTION_CLAIM',
      )
    ) {
      const note = flags.includes('UNEXECUTED_ACTION_CLAIM')
        ? '\n\n(Lưu ý: trợ lý không tạo hay thay đổi lịch hẹn. Bạn tự xác nhận ở trang đặt lịch; giá và giờ chính xác là số trong thẻ.)'
        : '\n\n(Lưu ý: giá chính xác là số hiển thị trong thẻ và trang gói chụp.)';
      emit({ type: 'text.delta', text: note });
      reply += note;
    }

    if (errorCode && errorCode !== 'CLIENT_ABORTED') {
      const fallback = await this.fallbackBlocks();
      emit({
        type: 'error',
        code: 'AI_UNAVAILABLE',
        message:
          'Trợ lý đang gặp sự cố khi trả lời. Bạn có thể thử lại sau ít phút, hoặc xem gói chụp và liên hệ studio.',
        fallback,
      });
      blocks.push(...fallback);
    }
    const quickReplies = filter.quickReplies;
    if (quickReplies.length && !errorCode)
      emit({ type: 'quick_replies', items: quickReplies });
    emit({ type: 'message.end', messageId, finishReason });

    // Persist the turn without the customer's raw text (it is stored redacted above).
    await this.prisma.$transaction([
      this.prisma.aiMessage.create({
        data: {
          id: messageId,
          conversationId: conversation.id,
          role: 'ASSISTANT',
          content: redact(reply),
          uiBlocks: blocks.length
            ? (blocks as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          quickReplies: quickReplies.length ? quickReplies : Prisma.JsonNull,
          providerContent: errorCode
            ? Prisma.JsonNull
            : (turn.slice(1) as unknown as Prisma.InputJsonValue),
          model: settings.model,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cachedTokens: usage.cachedInputTokens,
          costMicroUsd: cost,
          latencyMs: Date.now() - started,
          finishReason,
          errorCode,
          groundingFlags: flags,
        },
      }),
      ...(toolLogs.length
        ? [this.prisma.aiToolCall.createMany({ data: toolLogs })]
        : []),
      this.prisma.aiConversation.update({
        where: { id: conversation.id },
        data: {
          state: state as Prisma.InputJsonValue,
          toolCallCount: { increment: toolLogs.length },
          inputTokens: { increment: usage.inputTokens },
          outputTokens: { increment: usage.outputTokens },
          cachedTokens: { increment: usage.cachedInputTokens },
          costMicroUsd: { increment: cost },
          lastMessageAt: new Date(),
          provider: settings.provider,
          model: settings.model,
        },
      }),
    ]);
  }

  /**
   * Answers an out-of-scope message with a fixed reply. Nothing reaches the
   * model context afterwards: the reply has no provider transcript, the
   * customer's message is marked, and the booking draft is left as it was.
   */
  private async refuseOutOfScope(input: {
    conversationId: string;
    messageId: string;
    userMessageId: string;
    category: ScopeCategory;
    settings: AiRuntimeSettings;
    state: ConversationState;
    usage: LlmUsage;
    cost: number;
    latencyMs: number;
    emit: TurnInput['emit'];
  }) {
    const { settings, usage, emit } = input;
    const reply = scopeRefusal(settings.scopeStrictness, input.state);
    emit({ type: 'text.delta', text: reply.text });
    emit({ type: 'quick_replies', items: reply.quickReplies });
    emit({
      type: 'message.end',
      messageId: input.messageId,
      finishReason: 'scope_refused',
    });
    await this.prisma.$transaction([
      this.prisma.aiMessage.create({
        data: {
          id: input.messageId,
          conversationId: input.conversationId,
          role: 'ASSISTANT',
          content: reply.text,
          quickReplies: reply.quickReplies,
          providerContent: Prisma.JsonNull,
          model: settings.model,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cachedTokens: usage.cachedInputTokens,
          costMicroUsd: input.cost,
          latencyMs: input.latencyMs,
          finishReason: 'scope_refused',
          groundingFlags: [`SCOPE_REFUSED:${input.category}`],
        },
      }),
      this.prisma.aiMessage.update({
        where: { id: input.userMessageId },
        data: { groundingFlags: ['SCOPE_REFUSED'] },
      }),
      this.prisma.aiConversation.update({
        where: { id: input.conversationId },
        data: {
          inputTokens: { increment: usage.inputTokens },
          outputTokens: { increment: usage.outputTokens },
          cachedTokens: { increment: usage.cachedInputTokens },
          costMicroUsd: { increment: input.cost },
          lastMessageAt: new Date(),
          provider: settings.provider,
          model: settings.model,
        },
      }),
    ]);
  }

  /** Earlier customer messages (redacted as stored), oldest first. */
  private async customerMessages(conversationId: string): Promise<string[]> {
    const rows = await this.prisma.aiMessage.findMany({
      where: {
        conversationId,
        role: 'USER',
        NOT: { groundingFlags: { has: 'SCOPE_REFUSED' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { content: true },
    });
    // The newest row is the message being answered now.
    return rows
      .slice(1)
      .reverse()
      .map((row) => row.content);
  }

  private historySources(history: LlmMessage[]): unknown[] {
    return history
      .flatMap((message) =>
        message.content.map((part) =>
          part.type === 'text'
            ? message.role === 'user'
              ? part.text
              : null
            : part.type === 'tool_result'
              ? part.output
              : null,
        ),
      )
      .filter((item) => item !== null);
  }

  /**
   * Rebuilds the model context from stored turns: the customer's text plus
   * the assistant transcript (tool calls and results). Older tool results are
   * shortened and the oldest turns dropped to stay under the token budget.
   */
  async history(
    conversationId: string,
    maxContextTokens: number,
  ): Promise<LlmMessage[]> {
    const rows = await this.prisma.aiMessage.findMany({
      where: { conversationId, role: { in: ['USER', 'ASSISTANT'] } },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        role: true,
        content: true,
        providerContent: true,
        errorCode: true,
      },
    });
    rows.reverse();
    // Drop the newest USER row: it is the message being answered now.
    if (rows.at(-1)?.role === 'USER') rows.pop();

    const turns: LlmMessage[][] = [];
    for (const row of rows) {
      if (row.role === 'USER')
        turns.push([
          { role: 'user', content: [{ type: 'text', text: row.content }] },
        ]);
      else if (
        turns.length &&
        !row.errorCode &&
        Array.isArray(row.providerContent)
      )
        turns[turns.length - 1].push(
          ...(row.providerContent as unknown as LlmMessage[]),
        );
    }
    const answered = turns.filter((turn) => turn.length > 1);
    answered.forEach((turn, index) => {
      if (index >= answered.length - FULL_TOOL_RESULT_TURNS) return;
      for (const message of turn)
        message.content = message.content.map((part) =>
          part.type === 'tool_result'
            ? {
                ...part,
                output: {
                  omitted:
                    'Kết quả cũ đã rút gọn; gọi lại công cụ nếu cần số liệu.',
                },
              }
            : part,
        );
    });
    const budget = Math.max(2000, maxContextTokens - 8000);
    while (answered.length > 1 && estimateTokens(answered) > budget)
      answered.shift();
    return answered.flat();
  }
}
