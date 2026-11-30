/** Provider-neutral embedding contract used by indexing and retrieval. */
export interface EmbeddingResult {
  vectors: number[][];
  /** Tokens billed by the provider (0 for local embeddings). */
  tokens: number;
}

export interface EmbeddingProvider {
  readonly id: 'openai' | 'local' | 'fake';
  /** Stored with every vector; vectors of different models are never compared. */
  readonly model: string;
  readonly dimensions: number;
  readonly configured: boolean;
  readonly maxBatchSize: number;
  embed(texts: string[], signal?: AbortSignal): Promise<EmbeddingResult>;
}

export type EmbeddingErrorCode =
  | 'NOT_CONFIGURED'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'BAD_REQUEST'
  | 'DIMENSION_MISMATCH'
  | 'BAD_RESPONSE';

export class EmbeddingError extends Error {
  constructor(
    readonly code: EmbeddingErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}
