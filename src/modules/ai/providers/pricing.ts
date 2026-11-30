import type { LlmUsage } from './llm-provider.js';

/** USD per million tokens. */
export type ModelPrice = {
  input: number;
  output: number;
  cachedInput: number;
  cacheWrite?: number;
  /** Prompts longer than this pay the `long*` rates for the whole request. */
  longPromptThreshold?: number;
  longInput?: number;
  longOutput?: number;
  longCachedInput?: number;
};

/**
 * List prices checked on 29/11/2026 (docs/AI_ASSISTANT_PLAN.md §13.3).
 * Admins override them in AiSettings.modelPricing when prices change.
 */
export const DEFAULT_MODEL_PRICES: Record<string, ModelPrice> = {
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cachedInput: 0.01,
    cacheWrite: 0.125,
    longPromptThreshold: 100_000,
    longInput: 0.5,
    longOutput: 2.5,
    longCachedInput: 0.05,
  },
  'claude-sonnet-5-5': { input: 2, output: 10, cachedInput: 0.1 },
  // OpenAI list prices checked on 30/11/2026 (developers.openai.com/api/docs/models).
  'gpt-6-luna': {
    input: 0.1,
    output: 0.5,
    cachedInput: 0.01,
    longPromptThreshold: 272_000,
    longInput: 0.2,
    longOutput: 0.75,
    longCachedInput: 0.02,
  },
  'gpt-6.1-terra': {
    input: 1,
    output: 5,
    cachedInput: 0.05,
    longPromptThreshold: 272_000,
    longInput: 2,
    longOutput: 7.5,
    longCachedInput: 0.1,
  },
  fake: { input: 0, output: 0, cachedInput: 0 },
};

export type ChatProviderId = 'anthropic' | 'openai' | 'fake';

/** Model used when nothing else is configured, and suggestions per provider. */
export const PROVIDER_MODELS: Record<
  ChatProviderId,
  { defaultModel: string; models: string[] }
> = {
  anthropic: {
    defaultModel: 'claude-haiku-5-5',
    models: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
  },
  openai: {
    defaultModel: 'gpt-6-luna',
    models: ['gpt-6-luna', 'gpt-6.1-terra'],
  },
  fake: { defaultModel: 'fake', models: ['fake'] },
};

export function readModelPrices(
  overrides: unknown,
): Record<string, ModelPrice> {
  const prices = { ...DEFAULT_MODEL_PRICES };
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides)) {
    for (const [model, value] of Object.entries(overrides)) {
      const price = value as Partial<ModelPrice>;
      if (
        typeof price?.input === 'number' &&
        typeof price.output === 'number' &&
        price.input >= 0 &&
        price.output >= 0
      )
        prices[model] = {
          cachedInput: price.input,
          ...price,
        } as ModelPrice;
    }
  }
  return prices;
}

/** Estimated cost in micro-USD (1e-6 USD), rounded up. */
export function estimateCostMicroUsd(
  usage: LlmUsage,
  price: ModelPrice | undefined,
): number {
  if (!price) return 0;
  const promptTokens =
    usage.inputTokens + usage.cachedInputTokens + usage.cacheWriteTokens;
  const long =
    price.longPromptThreshold !== undefined &&
    promptTokens > price.longPromptThreshold;
  const input = long ? (price.longInput ?? price.input) : price.input;
  const output = long ? (price.longOutput ?? price.output) : price.output;
  const cached = long
    ? (price.longCachedInput ?? price.cachedInput)
    : price.cachedInput;
  const write = (price.cacheWrite ?? price.input) * (long ? 5 : 1);
  // USD per million tokens equals micro-USD per token.
  return Math.ceil(
    usage.inputTokens * input +
      usage.outputTokens * output +
      usage.cachedInputTokens * cached +
      usage.cacheWriteTokens * write,
  );
}
