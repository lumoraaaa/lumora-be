import type {
  EmbeddingProvider,
  EmbeddingResult,
} from './embedding-provider.js';
import { foldVietnamese } from '../normalize.js';

/**
 * Offline lexical embedding: hashes words, word pairs and character
 * trigrams (with and without Vietnamese diacritics) into a fixed-size,
 * L2-normalised vector. It matches shared wording and tolerates missing
 * diacritics and small typos, but it does not understand meaning or
 * synonyms. Intended for development, tests and as a no-cost fallback;
 * production should use a semantic model (AI_EMBEDDING_PROVIDER=openai).
 */
const STOPWORDS = new Set(
  'la va cua co khong cho duoc cac nhung mot khi thi minh ban toi ve voi tai nay do nao gi de o tu den nhu se da dang roi nhe a a oi vay the thi'.split(
    ' ',
  ),
);

function fnv1a(text: string, seed = 0x811c9dc5) {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function localEmbedding(text: string, dimensions: number): number[] {
  const vector = new Float64Array(dimensions);
  const add = (feature: string, weight: number) => {
    const hash = fnv1a(feature);
    const sign = fnv1a(feature, 0x9747b28c) & 1 ? 1 : -1;
    vector[hash % dimensions] += sign * weight;
  };
  const words = text
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const folded = words.map(foldVietnamese);
  const counts = new Map<string, number>();
  const bump = (feature: string, weight: number) =>
    counts.set(feature, (counts.get(feature) ?? 0) + weight);
  folded.forEach((word, index) => {
    const stop = STOPWORDS.has(word);
    bump(`w:${word}`, stop ? 0.2 : 1);
    if (words[index] !== word) bump(`a:${words[index]}`, stop ? 0.1 : 0.5);
    if (index > 0) bump(`b:${folded[index - 1]}_${word}`, 0.8);
    if (!stop && word.length > 2) {
      const padded = `^${word}$`;
      for (let start = 0; start + 3 <= padded.length; start += 1)
        bump(`c:${padded.slice(start, start + 3)}`, 0.25);
    }
  });
  for (const [feature, weight] of counts)
    add(feature, 1 + Math.log(weight + 1));
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  return Array.from(vector, (value) => value / norm);
}

export class LocalEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'local' as const;
  readonly configured = true;
  readonly maxBatchSize = 256;

  constructor(
    readonly model: string,
    readonly dimensions: number,
  ) {}

  async embed(texts: string[]): Promise<EmbeddingResult> {
    return {
      vectors: texts.map((text) => localEmbedding(text, this.dimensions)),
      tokens: 0,
    };
  }
}
