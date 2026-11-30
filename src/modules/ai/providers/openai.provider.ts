import {
  LlmProviderError,
  type LlmFinishReason,
  type LlmMessage,
  type LlmProvider,
  type LlmRequest,
  type LlmStreamEvent,
  type LlmUsage,
} from './llm-provider.js';
import { parseSse } from './sse-parser.js';

type ResponsesInputItem =
  | {
      role: 'user' | 'assistant';
      content: { type: 'input_text' | 'output_text'; text: string }[];
    }
  | { type: 'function_call'; call_id: string; name: string; arguments: string }
  | { type: 'function_call_output'; call_id: string; output: string };

/** Model families that reason before answering (GPT-5 and later, o-series). */
const REASONING_MODEL = /^(gpt-[5-9]|o\d)/i;
/** Reasoning tokens count toward the output cap, so leave room for them. */
const REASONING_HEADROOM_TOKENS = 2048;
/** Optional request fields a model may reject; dropped and retried once. */
const OPTIONAL_PARAMS = ['temperature', 'reasoning'] as const;

/**
 * Maps the neutral transcript to Responses API input items. Tool results are
 * standalone `function_call_output` items, and assistant tool calls become
 * `function_call` items placed after the assistant's text.
 */
export function toResponsesInput(messages: LlmMessage[]): ResponsesInputItem[] {
  const items: ResponsesInputItem[] = [];
  for (const message of messages) {
    const text = message.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim();
    if (message.role === 'user') {
      for (const part of message.content)
        if (part.type === 'tool_result')
          items.push({
            type: 'function_call_output',
            call_id: part.toolCallId,
            output: JSON.stringify(
              part.isError ? { error: part.output } : part.output,
            ),
          });
      if (text)
        items.push({ role: 'user', content: [{ type: 'input_text', text }] });
      continue;
    }
    if (text)
      items.push({
        role: 'assistant',
        content: [{ type: 'output_text', text }],
      });
    for (const part of message.content)
      if (part.type === 'tool_call')
        items.push({
          type: 'function_call',
          call_id: part.id,
          name: part.name,
          arguments: JSON.stringify(part.input ?? {}),
        });
  }
  return items;
}

/**
 * OpenAI Responses API adapter using `fetch` and streaming SSE (no vendor SDK).
 * The Responses API is used because newer GPT models only support function
 * calling there. OpenAI caches long prompt prefixes automatically, so the
 * stable instructions are sent first.
 */
export class OpenAiProvider implements LlmProvider {
  readonly id = 'openai';

  constructor(
    private readonly apiKey: string | undefined,
    private readonly baseUrl: string,
  ) {}

  get configured() {
    return Boolean(this.apiKey);
  }

  private body(request: LlmRequest, omit: Set<string>) {
    const reasoning = REASONING_MODEL.test(request.model);
    return {
      model: request.model,
      stream: true,
      store: false,
      instructions: `${request.system.stable}\n\n${request.system.dynamic}`,
      input: toResponsesInput(request.messages),
      tools: request.tools.map((tool) => ({
        type: 'function',
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      })),
      ...(request.toolChoice
        ? { tool_choice: { type: 'function', name: request.toolChoice.name } }
        : {}),
      max_output_tokens:
        request.maxOutputTokens + (reasoning ? REASONING_HEADROOM_TOKENS : 0),
      // Reasoning models reject custom temperatures; keep them fast instead.
      ...(reasoning
        ? omit.has('reasoning')
          ? {}
          : { reasoning: { effort: 'low' } }
        : omit.has('temperature')
          ? {}
          : { temperature: request.temperature }),
    };
  }

  private async open(request: LlmRequest): Promise<Response> {
    const omit = new Set<string>();
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await fetch(
          `${this.baseUrl.replace(/\/$/, '')}/v1/responses`,
          {
            method: 'POST',
            signal: request.signal,
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify(this.body(request, omit)),
          },
        );
      } catch (error) {
        if (
          (error as Error).name === 'AbortError' ||
          (error as Error).name === 'TimeoutError'
        )
          throw new LlmProviderError('TIMEOUT', 'Provider request timed out');
        throw new LlmProviderError('UNAVAILABLE', 'Provider unreachable');
      }
      if (response.ok && response.body) return response;
      const status = response.status;
      const detail = await response.text().catch(() => '');
      // Models differ in which sampling options they accept.
      const rejected = OPTIONAL_PARAMS.find(
        (param) => !omit.has(param) && detail.includes(param),
      );
      if (status === 400 && rejected && attempt < OPTIONAL_PARAMS.length) {
        omit.add(rejected);
        continue;
      }
      throw new LlmProviderError(
        status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE',
        `Provider responded ${status}`,
      );
    }
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmStreamEvent> {
    if (!this.apiKey)
      throw new LlmProviderError('UNAVAILABLE', 'Missing OpenAI API key');
    const response = await this.open(request);

    const usage: LlmUsage = {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
    };
    let finishReason: LlmFinishReason = 'end';
    let sawToolCall = false;
    const calls = new Map<
      string,
      { callId: string; name: string; json: string }
    >();

    const finish = (payload: any) => {
      const value = payload.response?.usage;
      if (value) {
        const cached = value.input_tokens_details?.cached_tokens ?? 0;
        usage.inputTokens = Math.max(0, (value.input_tokens ?? 0) - cached);
        usage.cachedInputTokens = cached;
        usage.outputTokens = value.output_tokens ?? 0;
      }
    };

    try {
      for await (const { data } of parseSse(response.body!)) {
        if (data === '[DONE]') break;
        let payload: any;
        try {
          payload = JSON.parse(data);
        } catch {
          continue;
        }
        switch (payload.type) {
          case 'response.output_text.delta':
            if (payload.delta)
              yield { type: 'text_delta', text: payload.delta };
            break;
          case 'response.refusal.delta':
            finishReason = 'refusal';
            break;
          case 'response.output_item.added':
            if (payload.item?.type === 'function_call')
              calls.set(payload.item.id, {
                callId: payload.item.call_id,
                name: payload.item.name,
                json: payload.item.arguments ?? '',
              });
            break;
          case 'response.function_call_arguments.delta': {
            const call = calls.get(payload.item_id);
            if (call) call.json += payload.delta ?? '';
            break;
          }
          case 'response.output_item.done': {
            const item = payload.item;
            if (item?.type !== 'function_call') break;
            const call = calls.get(item.id);
            const json = item.arguments ?? call?.json ?? '';
            let input: unknown = {};
            try {
              input = json ? JSON.parse(json) : {};
            } catch {
              input = { __invalidJson: json.slice(0, 200) };
            }
            sawToolCall = true;
            yield {
              type: 'tool_call',
              id: item.call_id ?? call?.callId,
              name: item.name ?? call?.name,
              input,
            };
            calls.delete(item.id);
            break;
          }
          case 'response.completed':
            finish(payload);
            if (sawToolCall) finishReason = 'tool_use';
            break;
          case 'response.incomplete':
            finish(payload);
            finishReason =
              payload.response?.incomplete_details?.reason === 'content_filter'
                ? 'refusal'
                : 'max_tokens';
            break;
          case 'response.failed':
          case 'error': {
            const code: string =
              payload.response?.error?.code ?? payload.code ?? 'stream error';
            throw new LlmProviderError(
              /rate_limit/.test(code) ? 'RATE_LIMITED' : 'UNAVAILABLE',
              code,
            );
          }
          default:
            break;
        }
      }
    } catch (error) {
      if (error instanceof LlmProviderError) throw error;
      if (
        (error as Error).name === 'AbortError' ||
        (error as Error).name === 'TimeoutError'
      )
        throw new LlmProviderError('TIMEOUT', 'Provider stream timed out');
      throw new LlmProviderError('BAD_RESPONSE', 'Provider stream failed');
    }
    yield { type: 'done', finishReason, usage };
  }
}
