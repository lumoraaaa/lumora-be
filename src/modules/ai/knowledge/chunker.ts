import { createHash } from 'node:crypto';
import { detectInjection, estimateTokens } from './normalize.js';

export type ChunkingOptions = {
  /** Upper bound per chunk (estimated tokens). */
  maxTokens: number;
  /** Small neighbouring sections are merged until a chunk reaches this size. */
  minTokens: number;
  /** Text repeated from the previous chunk when a section is split. */
  overlapTokens: number;
};

export const DEFAULT_CHUNKING: ChunkingOptions = {
  maxTokens: 450,
  minTokens: 120,
  overlapTokens: 50,
};

export type KnowledgeChunk = {
  ordinal: number;
  headingPath: string[];
  content: string;
  /** Title + headings + content: the text that gets embedded. */
  embeddingText: string;
  tokenCount: number;
  contentHash: string;
  flags: string[];
};

type Section = {
  path: string[];
  level: number;
  heading: string | null;
  blocks: string[];
  faq: boolean;
};

const FAQ_LINE = /^(hỏi|câu hỏi|q)\s*[:.]\s*(.+)$/i;
/** Blocks that qualify the previous one stay attached to it. */
const QUALIFIER =
  /^(lưu ý|ngoại lệ|trừ khi|trừ trường hợp|trường hợp|tuy nhiên|riêng|nếu|khi đó|điều kiện)(?=[\s:,.]|$)/iu;

const isListLine = (line: string) => /^\s*(- |\d+[.)] )/.test(line);

/** Splits a section body into paragraphs and list blocks. */
function toBlocks(lines: string[]): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let currentIsList = false;
  const flush = () => {
    if (current.length) blocks.push(current.join('\n'));
    current = [];
  };
  for (const line of lines) {
    if (!line.trim()) {
      flush();
      continue;
    }
    const list = isListLine(line);
    // A list continues through its items; a new paragraph starts a block.
    if (
      current.length &&
      list !== currentIsList &&
      !(currentIsList && /^\s{2,}/.test(line))
    )
      flush();
    currentIsList = list || (currentIsList && /^\s{2,}/.test(line));
    current.push(line);
  }
  flush();
  // Keep an introduction ending with ":" with what follows, and attach
  // qualifiers (notes, exceptions, conditions) to the rule they qualify.
  const merged: string[] = [];
  for (const block of blocks) {
    const previous = merged.at(-1);
    if (
      previous !== undefined &&
      (/:\s*$/.test(previous) || QUALIFIER.test(block.trimStart()))
    )
      merged[merged.length - 1] = `${previous}\n${block}`;
    else merged.push(block);
  }
  return merged;
}

function parseSections(content: string, faqDocument: boolean): Section[] {
  const sections: Section[] = [];
  const path: string[] = [];
  let lines: string[] = [];
  let heading: string | null = null;
  let level = 0;
  let faq = false;
  const flush = () => {
    const blocks = toBlocks(lines);
    if (blocks.length || heading)
      sections.push({ path: [...path], level, heading, blocks, faq });
    lines = [];
  };
  for (const raw of content.split('\n')) {
    const match = /^(#{1,6}) (.+)$/.exec(raw);
    const faqLine = FAQ_LINE.exec(raw.trim());
    if (match) {
      flush();
      level = match[1].length;
      const text = match[2].trim();
      path.splice(level - 1);
      while (path.length < level - 1) path.push('');
      path.push(text);
      heading = text;
      faq = faqDocument || /\?\s*$/.test(text);
    } else if (faqLine) {
      // "Hỏi: …" starts a new question–answer pair.
      flush();
      heading = faqLine[2].trim();
      level = 0;
      faq = true;
      lines.push(heading);
      continue;
    } else lines.push(raw.replace(/^(đáp|trả lời|a)\s*[:.]\s*/i, ''));
  }
  flush();
  return sections.map((section) => ({
    ...section,
    path: section.path.filter(Boolean),
  }));
}

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d"“(])/u).flatMap((sentence) => {
    if (estimateTokens(sentence) <= 400) return [sentence];
    const parts: string[] = [];
    for (let start = 0; start < sentence.length; start += 1100)
      parts.push(sentence.slice(start, start + 1100));
    return parts;
  });
}

function tail(text: string, tokens: number): string {
  const sentences = splitSentences(text.replace(/\n+/g, ' '));
  const kept: string[] = [];
  for (let index = sentences.length - 1; index >= 0; index -= 1) {
    if (estimateTokens([sentences[index], ...kept].join(' ')) > tokens) break;
    kept.unshift(sentences[index]);
  }
  return kept.join(' ');
}

/**
 * Splits a normalised document into retrieval chunks:
 * - each FAQ question with its answer is one chunk;
 * - sections stay whole when they fit; small neighbouring sections are
 *   merged until `minTokens`;
 * - large sections are split on block, then sentence, boundaries with
 *   `overlapTokens` repeated from the previous part.
 */
export function chunkDocument(input: {
  title: string;
  content: string;
  faq?: boolean;
  options?: Partial<ChunkingOptions>;
}): KnowledgeChunk[] {
  const options = { ...DEFAULT_CHUNKING, ...input.options };
  const sections = parseSections(input.content, Boolean(input.faq));
  const pieces: { path: string[]; text: string }[] = [];
  let current: { path: string[]; parts: string[] } | null = null;
  const size = (parts: string[]) => estimateTokens(parts.join('\n\n'));
  const close = () => {
    if (current?.parts.length)
      pieces.push({ path: current.path, text: current.parts.join('\n\n') });
    current = null;
  };

  for (const section of sections) {
    const headingLine =
      section.heading && section.level
        ? `${'#'.repeat(section.level)} ${section.heading}`
        : null;
    const body = section.blocks;
    if (section.faq) {
      close();
      const text = [
        headingLine && !body[0]?.startsWith(section.heading!)
          ? headingLine
          : null,
        ...body,
      ]
        .filter(Boolean)
        .join('\n\n');
      if (estimateTokens(text) <= options.maxTokens) {
        pieces.push({ path: section.path, text });
        continue;
      }
    }
    const blocks = [
      ...(headingLine && !section.faq ? [headingLine] : []),
      ...body,
    ];
    // Start a new chunk at a section boundary once the current one is big enough.
    if (
      current &&
      (size(current.parts) >= options.minTokens ||
        size([...current.parts, ...blocks]) > options.maxTokens)
    )
      close();
    for (const block of blocks) {
      const pieceList =
        estimateTokens(block) > options.maxTokens
          ? splitSentences(block)
          : [block];
      for (const piece of pieceList) {
        if (!current) current = { path: section.path, parts: [] };
        if (
          current.parts.length &&
          size([...current.parts, piece]) > options.maxTokens
        ) {
          const previous = current.parts.join('\n\n');
          close();
          const overlap = tail(previous, options.overlapTokens);
          current = {
            path: section.path,
            parts: overlap && overlap !== piece ? [overlap] : [],
          };
        }
        current.parts.push(piece);
      }
    }
    if (section.faq) close();
  }
  close();

  return pieces
    .filter((piece) => piece.text.trim())
    .map((piece, ordinal) => {
      const header = [input.title, piece.path.join(' › ')]
        .filter(Boolean)
        .join('\n');
      const embeddingText = `${header}\n\n${piece.text}`.trim();
      return {
        ordinal,
        headingPath: piece.path,
        content: piece.text,
        embeddingText,
        tokenCount: estimateTokens(embeddingText),
        contentHash: createHash('sha256').update(embeddingText).digest('hex'),
        flags: detectInjection(piece.text) ? ['suspicious_instructions'] : [],
      };
    });
}
