/**
 * Provider-neutral contract between the chat orchestrator and an LLM API.
 * Adapters translate this shape to a vendor API; nothing outside
 * `providers/` depends on a vendor format.
 */
export type JsonSchema = Record<string, unknown>;

export interface LlmToolSpec {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

export type LlmContent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | {
      type: 'tool_result';
      toolCallId: string;
      output: unknown;
      isError?: boolean;
    };

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: LlmContent[];
}

export interface LlmRequest {
  model: string;
  /** Stable part first so providers with prompt caching can reuse it. */
  system: { stable: string; dynamic: string };
  messages: LlmMessage[];
  tools: LlmToolSpec[];
  maxOutputTokens: number;
  temperature: number;
  signal: AbortSignal;
  /** Forces the model to call this tool on this request. */
  toolChoice?: { name: string };
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
}

export type LlmFinishReason = 'end' | 'tool_use' | 'max_tokens' | 'refusal';

export type LlmStreamEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'done'; finishReason: LlmFinishReason; usage: LlmUsage };

export interface LlmProvider {
  readonly id: string;
  /** Whether the provider can be called (credentials present). */
  readonly configured: boolean;
  stream(request: LlmRequest): AsyncIterable<LlmStreamEvent>;
}

/** Errors the orchestrator can report without leaking vendor details. */
export class LlmProviderError extends Error {
  constructor(
    readonly code: 'TIMEOUT' | 'UNAVAILABLE' | 'RATE_LIMITED' | 'BAD_RESPONSE',
    message: string,
  ) {
    super(message);
  }
}
