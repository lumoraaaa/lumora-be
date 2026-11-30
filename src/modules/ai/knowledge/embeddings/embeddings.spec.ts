import { EmbeddingError } from './embedding-provider.js';
import { LocalEmbeddingProvider } from './local-embedding.provider.js';
import { OpenAiEmbeddingProvider } from './openai-embedding.provider.js';
import { toVectorLiteral } from './embedding.service.js';

const ok = (vectors: number[][], tokens = 7) =>
  new Response(
    JSON.stringify({
      data: vectors.map((embedding, index) => ({ index, embedding })).reverse(),
      usage: { prompt_tokens: tokens, total_tokens: tokens },
    }),
    { status: 200 },
  );

const provider = (
  overrides: Partial<
    ConstructorParameters<typeof OpenAiEmbeddingProvider>[0]
  > = {},
) =>
  new OpenAiEmbeddingProvider({
    apiKey: 'sk-test-0123456789abcdef',
    baseUrl: 'https://api.example',
    model: 'text-embedding-3-small',
    dimensions: 3,
    timeoutMs: 1000,
    sleep: async () => undefined,
    ...overrides,
  });

describe('OpenAiEmbeddingProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a batch, keeps input order and reports billed tokens', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      ok(
        [
          [1, 0, 0],
          [0, 1, 0],
        ],
        11,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await provider().embed(['một', 'hai']);
    expect(result).toEqual({
      vectors: [
        [1, 0, 0],
        [0, 1, 0],
      ],
      tokens: 11,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example/v1/embeddings');
    expect(init.headers.authorization).toBe('Bearer sk-test-0123456789abcdef');
    expect(JSON.parse(init.body)).toEqual({
      model: 'text-embedding-3-small',
      input: ['một', 'hai'],
      encoding_format: 'float',
      dimensions: 3,
    });
  });

  it('retries rate limits and server errors, honouring Retry-After', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{}', { status: 429, headers: { 'retry-after': '2' } }),
      )
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(ok([[0, 0, 1]]));
    vi.stubGlobal('fetch', fetchMock);
    await expect(provider({ sleep }).embed(['x'])).resolves.toMatchObject({
      vectors: [[0, 0, 1]],
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([2000, 1000]);
  });

  it('gives up after the retry budget and does not retry client errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 500 })),
    );
    await expect(
      provider({ maxRetries: 2 }).embed(['x']),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(
      (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls,
    ).toHaveLength(3);
    const badKey = vi
      .fn()
      .mockResolvedValue(new Response('{}', { status: 401 }));
    vi.stubGlobal('fetch', badKey);
    await expect(provider().embed(['x'])).rejects.toMatchObject({
      code: 'NOT_CONFIGURED',
    });
    expect(badKey).toHaveBeenCalledTimes(1);
  });

  it('rejects vectors whose dimension differs from the configuration', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([[1, 0]])));
    await expect(provider().embed(['x'])).rejects.toMatchObject({
      code: 'DIMENSION_MISMATCH',
    });
  });

  it('times out slow requests and needs an API key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal!.addEventListener('abort', () =>
              reject(Object.assign(new Error('t'), { name: 'TimeoutError' })),
            ),
          ),
      ),
    );
    await expect(
      provider({ timeoutMs: 20, maxRetries: 0 }).embed(['x']),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    await expect(
      provider({ apiKey: undefined }).embed(['x']),
    ).rejects.toBeInstanceOf(EmbeddingError);
  });
});

describe('LocalEmbeddingProvider and vector literals', () => {
  it('returns one vector per text with the configured dimension', async () => {
    const result = await new LocalEmbeddingProvider('local-hash-v1', 64).embed([
      'a b c',
      'd e f',
    ]);
    expect(result.vectors).toHaveLength(2);
    expect(result.vectors[0]).toHaveLength(64);
    expect(result.tokens).toBe(0);
  });

  it('formats finite numbers only', () => {
    expect(toVectorLiteral([0.123456789, -1, Number.NaN])).toBe(
      '[0.1234568,-1,0]',
    );
  });
});
