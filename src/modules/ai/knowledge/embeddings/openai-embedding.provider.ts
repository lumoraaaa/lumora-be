import {
  EmbeddingError,
  type EmbeddingProvider,
  type EmbeddingResult,
} from './embedding-provider.js';

type Options = {
  apiKey: string | undefined;
  baseUrl: string;
  model: string;
  dimensions: number;
  timeoutMs: number;
  /** Retries after the first attempt for 429, 5xx, network errors and timeouts. */
  maxRetries?: number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
};

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * OpenAI Embeddings API over `fetch` (no SDK). `dimensions` is sent for the
 * text-embedding-3 family, which supports shortened vectors.
 */
export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'openai' as const;
  readonly maxBatchSize = 96;
  readonly model: string;
  readonly dimensions: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: Options) {
    this.model = options.model;
    this.dimensions = options.dimensions;
    this.sleep = options.sleep ?? wait;
  }

  get configured() {
    return Boolean(this.options.apiKey);
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<EmbeddingResult> {
    if (!this.options.apiKey)
      throw new EmbeddingError(
        'NOT_CONFIGURED',
        'Thiếu AI_OPENAI_API_KEY cho embedding.',
      );
    if (!texts.length) return { vectors: [], tokens: 0 };
    if (texts.length > this.maxBatchSize)
      throw new EmbeddingError(
        'BAD_REQUEST',
        `Tối đa ${this.maxBatchSize} đoạn mỗi lần.`,
      );
    const maxRetries = this.options.maxRetries ?? 3;
    let lastError: EmbeddingError | undefined;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.request(texts, signal);
      } catch (error) {
        lastError =
          error instanceof EmbeddingError
            ? error
            : new EmbeddingError(
                'UNAVAILABLE',
                'Không gọi được dịch vụ embedding.',
                true,
              );
        if (!lastError.retryable || attempt === maxRetries || signal?.aborted)
          break;
        const retryAfter = (error as { retryAfterMs?: number }).retryAfterMs;
        await this.sleep(Math.min(10_000, retryAfter ?? 500 * 2 ** attempt));
      }
    }
    throw lastError!;
  }

  private async request(
    texts: string[],
    signal?: AbortSignal,
  ): Promise<EmbeddingResult> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs);
    let response: Response;
    try {
      response = await fetch(
        `${this.options.baseUrl.replace(/\/$/, '')}/v1/embeddings`,
        {
          method: 'POST',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${this.options.apiKey}`,
          },
          body: JSON.stringify({
            model: this.model,
            input: texts,
            encoding_format: 'float',
            ...(this.model.startsWith('text-embedding-3')
              ? { dimensions: this.dimensions }
              : {}),
          }),
        },
      );
    } catch (error) {
      const name = (error as Error).name;
      if (name === 'TimeoutError' || (name === 'AbortError' && timeout.aborted))
        throw new EmbeddingError(
          'TIMEOUT',
          'Dịch vụ embedding phản hồi quá lâu.',
          true,
        );
      if (name === 'AbortError')
        throw new EmbeddingError('TIMEOUT', 'Đã hủy yêu cầu embedding.');
      throw new EmbeddingError(
        'UNAVAILABLE',
        'Không kết nối được dịch vụ embedding.',
        true,
      );
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      const status = response.status;
      const error =
        status === 429
          ? new EmbeddingError(
              'RATE_LIMITED',
              'Dịch vụ embedding đang giới hạn tần suất.',
              true,
            )
          : status >= 500
            ? new EmbeddingError(
                'UNAVAILABLE',
                `Dịch vụ embedding lỗi ${status}.`,
                true,
              )
            : new EmbeddingError(
                status === 401 || status === 403
                  ? 'NOT_CONFIGURED'
                  : 'BAD_REQUEST',
                `Dịch vụ embedding từ chối yêu cầu (${status}).`,
              );
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0)
        Object.assign(error, { retryAfterMs: retryAfter * 1000 });
      throw error;
    }
    let body: {
      data?: { index: number; embedding: number[] }[];
      usage?: { prompt_tokens?: number; total_tokens?: number };
    };
    try {
      body = (await response.json()) as typeof body;
    } catch {
      throw new EmbeddingError(
        'BAD_RESPONSE',
        'Phản hồi embedding không hợp lệ.',
        true,
      );
    }
    const rows = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
    if (rows.length !== texts.length)
      throw new EmbeddingError(
        'BAD_RESPONSE',
        'Số vector trả về không khớp số đoạn gửi đi.',
      );
    for (const row of rows)
      if (
        !Array.isArray(row.embedding) ||
        row.embedding.length !== this.dimensions
      )
        throw new EmbeddingError(
          'DIMENSION_MISMATCH',
          `Model ${this.model} trả về ${row.embedding?.length ?? 0} chiều, cấu hình là ${this.dimensions}.`,
        );
    return {
      vectors: rows.map((row) => row.embedding),
      tokens: body.usage?.prompt_tokens ?? body.usage?.total_tokens ?? 0,
    };
  }
}
