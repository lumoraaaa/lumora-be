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

type AnthropicBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | {
      type: 'tool_result';
      tool_use_id: string;
      content: string;
      is_error?: boolean;
    };

function toAnthropicMessages(messages: LlmMessage[]) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content.map((part): AnthropicBlock => {
      if (part.type === 'text') return { type: 'text', text: part.text };
      if (part.type === 'tool_call')
        return {
          type: 'tool_use',
          id: part.id,
          name: part.name,
          input: part.input ?? {},
        };
      return {
        type: 'tool_result',
        tool_use_id: part.toolCallId,
        content: JSON.stringify(part.output),
        ...(part.isError ? { is_error: true } : {}),
      };
    }),
  }));
}

const STOP_REASONS: Record<string, LlmFinishReason> = {
  end_turn: 'end',
  stop_sequence: 'end',
  tool_use: 'tool_use',
  max_tokens: 'max_tokens',
  refusal: 'refusal',
};

/**
 * Anthropic Messages API adapter using `fetch` and streaming SSE, so the
 * backend needs no vendor SDK. The stable system prompt and the tool list are
 * marked for prompt caching.
 */
export class AnthropicProvider implements LlmProvider {
  readonly id = 'anthropic';

  constructor(
    private readonly apiKey: string | undefined,
    private readonly baseUrl: string,
  ) {}

  get configured() {
    return Boolean(this.apiKey);
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmStreamEvent> {
    if (!this.apiKey)
      throw new LlmProviderError('UNAVAILABLE', 'Missing Anthropic API key');
    const tools = request.tools.map((tool, index) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.inputSchema,
      ...(index === request.tools.length - 1
        ? { cache_control: { type: 'ephemeral' } }
        : {}),
    }));
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/v1/messages`, {
        method: 'POST',
        signal: request.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: request.model,
          max_tokens: request.maxOutputTokens,
          temperature: request.temperature,
          stream: true,
          system: [
            {
              type: 'text',
              text: request.system.stable,
              cache_control: { type: 'ephemeral' },
            },
            { type: 'text', text: request.system.dynamic },
          ],
          tools,
          ...(request.toolChoice
            ? { tool_choice: { type: 'tool', name: request.toolChoice.name } }
            : {}),
          messages: toAnthropicMessages(request.messages),
        }),
      });
    } catch (error) {
      if (
        (error as Error).name === 'AbortError' ||
        (error as Error).name === 'TimeoutError'
      )
        throw new LlmProviderError('TIMEOUT', 'Provider request timed out');
      throw new LlmProviderError('UNAVAILABLE', 'Provider unreachable');
    }
    if (!response.ok || !response.body) {
      const status = response.status;
      await response.body?.cancel().catch(() => undefined);
      throw new LlmProviderError(
        status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE',
        `Provider responded ${status}`,
      );
    }

    const usage: LlmUsage = {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
    };
    const readUsage = (value: Record<string, number> | undefined) => {
      if (!value) return;
      if (typeof value.input_tokens === 'number')
        usage.inputTokens = value.input_tokens;
      if (typeof value.output_tokens === 'number')
        usage.outputTokens = value.output_tokens;
      if (typeof value.cache_read_input_tokens === 'number')
        usage.cachedInputTokens = value.cache_read_input_tokens;
      if (typeof value.cache_creation_input_tokens === 'number')
        usage.cacheWriteTokens = value.cache_creation_input_tokens;
    };
    let finishReason: LlmFinishReason = 'end';
    const toolBlocks = new Map<
      number,
      { id: string; name: string; json: string }
    >();

    try {
      for await (const { event, data } of parseSse(response.body)) {
        if (event === 'ping') continue;
        let payload: any;
        try {
          payload = JSON.parse(data);
        } catch {
          continue;
        }
        switch (payload.type) {
          case 'message_start':
            readUsage(payload.message?.usage);
            break;
          case 'content_block_start':
            if (payload.content_block?.type === 'tool_use')
              toolBlocks.set(payload.index, {
                id: payload.content_block.id,
                name: payload.content_block.name,
                json: '',
              });
            break;
          case 'content_block_delta':
            if (payload.delta?.type === 'text_delta' && payload.delta.text)
              yield { type: 'text_delta', text: payload.delta.text };
            else if (payload.delta?.type === 'input_json_delta') {
              const block = toolBlocks.get(payload.index);
              if (block) block.json += payload.delta.partial_json ?? '';
            }
            break;
          case 'content_block_stop': {
            const block = toolBlocks.get(payload.index);
            if (block) {
              let input: unknown = {};
              try {
                input = block.json ? JSON.parse(block.json) : {};
              } catch {
                input = { __invalidJson: block.json.slice(0, 200) };
              }
              yield {
                type: 'tool_call',
                id: block.id,
                name: block.name,
                input,
              };
              toolBlocks.delete(payload.index);
            }
            break;
          }
          case 'message_delta':
            readUsage(payload.usage);
            if (payload.delta?.stop_reason)
              finishReason = STOP_REASONS[payload.delta.stop_reason] ?? 'end';
            break;
          case 'error':
            throw new LlmProviderError(
              payload.error?.type === 'rate_limit_error'
                ? 'RATE_LIMITED'
                : 'UNAVAILABLE',
              payload.error?.type ?? 'stream error',
            );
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
