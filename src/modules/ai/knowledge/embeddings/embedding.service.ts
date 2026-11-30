import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { aiConfig } from '../../../../config/ai.config.js';
import {
  EmbeddingError,
  type EmbeddingProvider,
  type EmbeddingResult,
} from './embedding-provider.js';
import { LocalEmbeddingProvider } from './local-embedding.provider.js';
import { OpenAiEmbeddingProvider } from './openai-embedding.provider.js';

/** USD per million tokens (checked 30/11/2026, docs/ai-knowledge-base.md). */
export const EMBEDDING_PRICES: Record<string, number> = {
  'text-embedding-3-small': 0.02,
  'text-embedding-3-large': 0.13,
  'local-hash-v1': 0,
};

export function createEmbeddingProvider(
  config: ConfigType<typeof aiConfig>,
): EmbeddingProvider {
  if (config.AI_EMBEDDING_PROVIDER === 'local')
    return new LocalEmbeddingProvider(
      config.AI_EMBEDDING_MODEL ?? 'local-hash-v1',
      config.AI_EMBEDDING_DIMENSIONS ?? 1024,
    );
  return new OpenAiEmbeddingProvider({
    apiKey: config.AI_OPENAI_API_KEY,
    baseUrl: config.AI_OPENAI_BASE_URL,
    model: config.AI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
    dimensions: config.AI_EMBEDDING_DIMENSIONS ?? 1536,
    timeoutMs: config.AI_EMBEDDING_TIMEOUT_MS,
  });
}

/** Embedding entry point for indexing and retrieval; batches and prices calls. */
@Injectable()
export class EmbeddingService {
  private current: EmbeddingProvider;

  constructor(@Inject(aiConfig.KEY) config: ConfigType<typeof aiConfig>) {
    this.current = createEmbeddingProvider(config);
  }

  get provider() {
    return this.current;
  }

  /** Tests swap the provider (e.g. a failing one) through this hook. */
  setProvider(provider: EmbeddingProvider) {
    this.current = provider;
  }

  describe() {
    const provider = this.current;
    return {
      provider: provider.id,
      model: provider.model,
      dimensions: provider.dimensions,
      configured: provider.configured,
      pricePerMillionUsd: EMBEDDING_PRICES[provider.model] ?? null,
      semantic: provider.id !== 'local',
    };
  }

  /** Micro-USD for a token count with the current model (0 when unknown). */
  costMicroUsd(tokens: number, model = this.current.model) {
    return Math.ceil(tokens * (EMBEDDING_PRICES[model] ?? 0));
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<EmbeddingResult> {
    const provider = this.current;
    if (!provider.configured)
      throw new EmbeddingError(
        'NOT_CONFIGURED',
        'Nhà cung cấp embedding chưa được cấu hình.',
      );
    const vectors: number[][] = [];
    let tokens = 0;
    for (let start = 0; start < texts.length; start += provider.maxBatchSize) {
      const batch = texts.slice(start, start + provider.maxBatchSize);
      const result = await provider.embed(batch, signal);
      for (const vector of result.vectors)
        if (
          vector.length !== provider.dimensions ||
          vector.some((value) => !Number.isFinite(value))
        )
          throw new EmbeddingError(
            'DIMENSION_MISMATCH',
            `Vector không khớp ${provider.dimensions} chiều của ${provider.model}.`,
          );
      vectors.push(...result.vectors);
      tokens += result.tokens;
    }
    return { vectors, tokens };
  }
}

/** pgvector literal: "[0.1,0.2,...]". Values are finite numbers only. */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.map((value) => (Number.isFinite(value) ? Number(value.toFixed(7)) : 0)).join(',')}]`;
}
