import { LlmProviderError, type LlmStreamEvent } from './llm-provider.js';
import { OpenAiProvider, toResponsesInput } from './openai.provider.js';
import { DEFAULT_MODEL_PRICES, estimateCostMicroUsd } from './pricing.js';

function sseBody(events: object[]) {
  const text =
    events
      .map(
        (event) =>
          `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`,
      )
      .join('') + 'data: [DONE]\n\n';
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

const request = (model = 'gpt-6-luna') => ({
  model,
  system: { stable: 'stable', dynamic: 'dynamic' },
  messages: [
    {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'Gói nào dưới 3 triệu?' }],
    },
  ],
  tools: [
    {
      name: 'search_packages',
      description: 'd',
      inputSchema: { type: 'object' },
    },
  ],
  maxOutputTokens: 700,
  temperature: 0.3,
  signal: new AbortController().signal,
});

async function collect(stream: AsyncIterable<LlmStreamEvent>) {
  const events: LlmStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const KEY = 'sk-test-openai-123456789';

describe('OpenAiProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('streams text, function calls and usage from the Responses API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        sseBody([
          { type: 'response.created', response: { id: 'resp_1' } },
          { type: 'response.output_text.delta', delta: 'Để mình ' },
          { type: 'response.output_text.delta', delta: 'xem nhé.' },
          {
            type: 'response.output_item.added',
            output_index: 1,
            item: {
              type: 'function_call',
              id: 'fc_1',
              call_id: 'call_1',
              name: 'search_packages',
              arguments: '',
            },
          },
          {
            type: 'response.function_call_arguments.delta',
            item_id: 'fc_1',
            delta: '{"budgetVnd":',
          },
          {
            type: 'response.function_call_arguments.delta',
            item_id: 'fc_1',
            delta: '3000000}',
          },
          {
            type: 'response.output_item.done',
            item: {
              type: 'function_call',
              id: 'fc_1',
              call_id: 'call_1',
              name: 'search_packages',
            },
          },
          {
            type: 'response.completed',
            response: {
              status: 'completed',
              usage: {
                input_tokens: 920,
                input_tokens_details: { cached_tokens: 800 },
                output_tokens: 42,
              },
            },
          },
        ]),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const events = await collect(
      new OpenAiProvider(KEY, 'https://api.example/').stream(request()),
    );
    expect(events).toEqual([
      { type: 'text_delta', text: 'Để mình ' },
      { type: 'text_delta', text: 'xem nhé.' },
      {
        type: 'tool_call',
        id: 'call_1',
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
    expect(url).toBe('https://api.example/v1/responses');
    expect(init.headers.authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      model: 'gpt-6-luna',
      stream: true,
      store: false,
      instructions: 'stable\n\ndynamic',
      reasoning: { effort: 'low' },
      max_output_tokens: 700 + 2048,
    });
    expect(body.temperature).toBeUndefined();
    expect(body.tools[0]).toEqual({
      type: 'function',
      name: 'search_packages',
      description: 'd',
      parameters: { type: 'object' },
    });
  });

  it('sends temperature to non-reasoning models and forces a tool', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          sseBody([{ type: 'response.completed', response: { usage: {} } }]),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    await collect(
      new OpenAiProvider(KEY, 'https://api.example').stream({
        ...request('gpt-4.1-mini'),
        toolChoice: { name: 'search_packages' },
      }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.temperature).toBe(0.3);
    expect(body.reasoning).toBeUndefined();
    expect(body.max_output_tokens).toBe(700);
    expect(body.tool_choice).toEqual({
      type: 'function',
      name: 'search_packages',
    });
  });

  it('retries once without a parameter the model rejects', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              message: "Unsupported parameter: 'reasoning.effort'",
              param: 'reasoning.effort',
            },
          }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          sseBody([
            { type: 'response.output_text.delta', delta: 'Chào bạn' },
            { type: 'response.completed', response: { usage: {} } },
          ]),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const events = await collect(
      new OpenAiProvider(KEY, 'https://api.example').stream(request()),
    );
    expect(events[0]).toEqual({ type: 'text_delta', text: 'Chào bạn' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse(fetchMock.mock.calls[1][1].body).reasoning,
    ).toBeUndefined();
  });

  it('reports truncated answers and maps errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          sseBody([
            { type: 'response.output_text.delta', delta: 'Một phần' },
            {
              type: 'response.incomplete',
              response: {
                incomplete_details: { reason: 'max_output_tokens' },
                usage: { input_tokens: 10, output_tokens: 700 },
              },
            },
          ]),
          { status: 200 },
        ),
      ),
    );
    const events = await collect(
      new OpenAiProvider(KEY, 'https://api.example').stream(request()),
    );
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      finishReason: 'max_tokens',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 429 })),
    );
    await expect(
      collect(new OpenAiProvider(KEY, 'https://api.example').stream(request())),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(
      collect(
        new OpenAiProvider(undefined, 'https://api.example').stream(request()),
      ),
    ).rejects.toBeInstanceOf(LlmProviderError);
  });

  it('maps the neutral transcript to Responses input items', () => {
    expect(
      toResponsesInput([
        { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Để mình xem' },
            {
              type: 'tool_call',
              id: 'call_1',
              name: 'search_packages',
              input: { q: 'cưới' },
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              toolCallId: 'call_1',
              output: { items: [] },
            },
          ],
        },
      ]),
    ).toEqual([
      { role: 'user', content: [{ type: 'input_text', text: 'Hi' }] },
      {
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Để mình xem' }],
      },
      {
        type: 'function_call',
        call_id: 'call_1',
        name: 'search_packages',
        arguments: '{"q":"cưới"}',
      },
      {
        type: 'function_call_output',
        call_id: 'call_1',
        output: '{"items":[]}',
      },
    ]);
  });

  it('prices GPT-6 Luna with cached input', () => {
    expect(
      estimateCostMicroUsd(
        {
          inputTokens: 2_000,
          outputTokens: 600,
          cachedInputTokens: 18_000,
          cacheWriteTokens: 0,
        },
        DEFAULT_MODEL_PRICES['gpt-6-luna'],
      ),
    ).toBe(680);
  });
});
