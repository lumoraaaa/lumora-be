import { AnthropicProvider } from './anthropic.provider.js';
import { LlmProviderError, type LlmStreamEvent } from './llm-provider.js';
import { DEFAULT_MODEL_PRICES, estimateCostMicroUsd } from './pricing.js';

function sseBody(events: object[]) {
  const text = events
    .map(
      (event) =>
        `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`,
    )
    .join('');
  // Split mid-event to exercise buffering across chunks.
  const bytes = new TextEncoder().encode(text);
  const middle = Math.floor(bytes.length / 2);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, middle));
      controller.enqueue(bytes.slice(middle));
      controller.close();
    },
  });
}

const request = () => ({
  model: 'claude-haiku-5-5',
  system: { stable: 'stable', dynamic: 'dynamic' },
  messages: [
    {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'Xin chào' }],
    },
  ],
  tools: [
    {
      name: 'search_packages',
      description: 'd',
      inputSchema: { type: 'object' },
    },
  ],
  maxOutputTokens: 100,
  temperature: 0.3,
  signal: new AbortController().signal,
});

async function collect(stream: AsyncIterable<LlmStreamEvent>) {
  const events: LlmStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe('AnthropicProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('streams text, tool calls and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        sseBody([
          {
            type: 'message_start',
            message: {
              usage: {
                input_tokens: 120,
                output_tokens: 1,
                cache_read_input_tokens: 800,
              },
            },
          },
          {
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'text', text: '' },
          },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: 'Để mình ' },
          },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: 'xem nhé.' },
          },
          { type: 'content_block_stop', index: 0 },
          {
            type: 'content_block_start',
            index: 1,
            content_block: {
              type: 'tool_use',
              id: 'toolu_1',
              name: 'search_packages',
              input: {},
            },
          },
          {
            type: 'content_block_delta',
            index: 1,
            delta: {
              type: 'input_json_delta',
              partial_json: '{"budgetVnd":',
            },
          },
          {
            type: 'content_block_delta',
            index: 1,
            delta: { type: 'input_json_delta', partial_json: '3000000}' },
          },
          { type: 'content_block_stop', index: 1 },
          {
            type: 'message_delta',
            delta: { stop_reason: 'tool_use' },
            usage: { output_tokens: 42 },
          },
          { type: 'message_stop' },
        ]),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const events = await collect(
      new AnthropicProvider(
        'sk-test-key-123456789',
        'https://api.example',
      ).stream(request()),
    );
    expect(events).toEqual([
      { type: 'text_delta', text: 'Để mình ' },
      { type: 'text_delta', text: 'xem nhé.' },
      {
        type: 'tool_call',
        id: 'toolu_1',
        name: 'search_packages',
        input: { budgetVnd: 3000000 },
      },
      {
        type: 'done',
        finishReason: 'tool_use',
        usage: {
          inputTokens: 120,
          outputTokens: 42,
          cachedInputTokens: 800,
          cacheWriteTokens: 0,
        },
      },
    ]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example/v1/messages');
    expect(init.headers['anthropic-version']).toBe('2023-06-01');
    const body = JSON.parse(init.body);
    expect(body.stream).toBe(true);
    expect(body.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(body.tools[0].input_schema).toEqual({ type: 'object' });
  });

  it('maps HTTP errors without exposing the response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{"error":"x"}', { status: 429 })),
    );
    await expect(
      collect(
        new AnthropicProvider(
          'sk-test-key-123456789',
          'https://api.example',
        ).stream(request()),
      ),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('refuses to call without an API key', async () => {
    await expect(
      collect(
        new AnthropicProvider(undefined, 'https://api.example').stream(
          request(),
        ),
      ),
    ).rejects.toBeInstanceOf(LlmProviderError);
  });
});

describe('pricing', () => {
  it('estimates Haiku 5.5 cost with cache reads', () => {
    expect(
      estimateCostMicroUsd(
        {
          inputTokens: 20_000,
          outputTokens: 600,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
        },
        DEFAULT_MODEL_PRICES['claude-haiku-5-5'],
      ),
    ).toBe(2300); // $0.0023
    expect(
      estimateCostMicroUsd(
        {
          inputTokens: 2_000,
          outputTokens: 600,
          cachedInputTokens: 18_000,
          cacheWriteTokens: 0,
        },
        DEFAULT_MODEL_PRICES['claude-haiku-5-5'],
      ),
    ).toBe(680);
  });

  it('applies the long-prompt tier above 100K tokens', () => {
    expect(
      estimateCostMicroUsd(
        {
          inputTokens: 101_000,
          outputTokens: 0,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
        },
        DEFAULT_MODEL_PRICES['claude-haiku-5-5'],
      ),
    ).toBe(50_500);
  });
});
