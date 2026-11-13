import { BadRequestException } from '@nestjs/common';

type TextMark = {
  type: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'link';
  attrs?: { href: string };
};
export type ArticleNode = {
  type: string;
  text?: string;
  attrs?: { level?: number; src?: string; alt?: string };
  marks?: TextMark[];
  content?: ArticleNode[];
};
export type ArticleDocument = { type: 'doc'; content: ArticleNode[] };

const containers = new Set([
  'doc',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
]);
const leaves = new Set(['text', 'hardBreak', 'horizontalRule', 'image']);
const blockChildren = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'image',
]);
const childTypes: Record<string, Set<string>> = {
  doc: blockChildren,
  paragraph: new Set(['text', 'hardBreak']),
  heading: new Set(['text', 'hardBreak']),
  bulletList: new Set(['listItem']),
  orderedList: new Set(['listItem']),
  listItem: blockChildren,
  blockquote: blockChildren,
  codeBlock: new Set(['text']),
};
const assetPattern =
  /^article-asset:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export const emptyArticleDocument: ArticleDocument = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

export function articleAssetId(src: string): string | null {
  return assetPattern.exec(src)?.[1] ?? null;
}

function validLink(href: string): boolean {
  try {
    const url = new URL(href);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !!url.hostname &&
      !Array.from(href).some((character) => character.charCodeAt(0) < 32)
    );
  } catch {
    return false;
  }
}

export function normalizeArticleDocument(value: unknown): ArticleDocument {
  let count = 0;
  let characters = 0;
  function fail(): never {
    throw new BadRequestException('Nội dung bài viết không hợp lệ.');
  }
  function walk(input: unknown, depth: number, parent?: string): ArticleNode {
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      depth > 12 ||
      ++count > 3000
    )
      fail();
    const data = input as Record<string, unknown>;
    const type = data.type;
    if (
      typeof type !== 'string' ||
      (!containers.has(type) && !leaves.has(type))
    )
      fail();
    if (parent ? !childTypes[parent]?.has(type) : type !== 'doc') fail();
    if (leaves.has(type) && data.content !== undefined) fail();
    if (type !== 'text' && data.marks !== undefined) fail();
    const result: ArticleNode = { type };
    if (type === 'text') {
      if (typeof data.text !== 'string') fail();
      characters += data.text.length;
      if (characters > 200_000) fail();
      result.text = data.text;
      if (data.marks !== undefined) {
        if (!Array.isArray(data.marks) || data.marks.length > 8) fail();
        result.marks = data.marks.map((mark: unknown) => {
          if (!mark || typeof mark !== 'object' || Array.isArray(mark)) fail();
          const entry = mark as Record<string, unknown>;
          if (
            !['bold', 'italic', 'underline', 'strike', 'code', 'link'].includes(
              String(entry.type),
            )
          )
            fail();
          if (entry.type !== 'link')
            return { type: entry.type as TextMark['type'] };
          const attrs = entry.attrs as Record<string, unknown> | undefined;
          const href = attrs?.href;
          if (
            typeof href !== 'string' ||
            href.length > 2048 ||
            !validLink(href)
          )
            fail();
          return { type: 'link', attrs: { href } };
        });
      }
    }
    if (type === 'image') {
      const attrs = data.attrs as Record<string, unknown> | undefined;
      const src = attrs?.src;
      if (typeof src !== 'string' || !articleAssetId(src)) fail();
      const alt = attrs?.alt;
      if (alt !== undefined && (typeof alt !== 'string' || alt.length > 200))
        fail();
      result.attrs = { src, ...(typeof alt === 'string' ? { alt } : {}) };
    }
    if (type === 'heading') {
      const attrs = data.attrs as Record<string, unknown> | undefined;
      const level = attrs?.level;
      if (![2, 3].includes(level as number)) fail();
      result.attrs = { level: level as number };
    }
    if (containers.has(type)) {
      if (data.content !== undefined && !Array.isArray(data.content)) fail();
      result.content =
        (data.content as unknown[] | undefined)?.map((child) =>
          walk(child, depth + 1, type),
        ) ?? [];
    }
    return result;
  }
  const node = walk(value, 0);
  if (node.type !== 'doc') fail();
  return node as ArticleDocument;
}

export function articleText(doc: ArticleDocument): string {
  const parts: string[] = [];
  function visit(node: ArticleNode) {
    if (node.text) parts.push(node.text);
    node.content?.forEach(visit);
  }
  visit(doc);
  return parts.join(' ').trim();
}

export function articleAssetIds(doc: ArticleDocument): string[] {
  const ids = new Set<string>();
  function visit(node: ArticleNode) {
    if (node.type === 'image' && node.attrs?.src) {
      const id = articleAssetId(node.attrs.src);
      if (id) ids.add(id);
    }
    node.content?.forEach(visit);
  }
  visit(doc);
  return [...ids];
}
