/**
 * Text preparation for the knowledge base: HTML removal, Unicode and
 * whitespace normalisation that keeps Markdown structure (headings,
 * paragraphs, lists), Vietnamese folding and a token estimate.
 */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
};

function decodeEntities(text: string) {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, code: string) => {
      if (code[0] === '#') {
        const value =
          code[1].toLowerCase() === 'x'
            ? parseInt(code.slice(2), 16)
            : Number(code.slice(1));
        return Number.isFinite(value) && value > 0 && value < 0x110000
          ? String.fromCodePoint(value)
          : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    },
  );
}

/** Turns simple HTML into Markdown-like text; other tags are dropped. */
function htmlToText(html: string) {
  return html
    .replace(/<(script|style|noscript|template)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<h([1-6])[^>]*>/gi,
      (_match, level: string) => `\n\n${'#'.repeat(Number(level))} `,
    )
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|ul|ol|table|tr|blockquote)>/gi, '\n\n')
    .replace(
      /<(p|div|section|article|ul|ol|table|tr|blockquote)[^>]*>/gi,
      '\n\n',
    )
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<[^>]+>/g, '');
}

const looksLikeHtml = (text: string) =>
  /<\/?(p|div|br|h[1-6]|li|ul|ol|span|strong|em|a|table)\b[^>]*>/i.test(text);

export function normalizeContent(raw: string): string {
  let text = raw.normalize('NFC').replace(/\r\n?/g, '\n');
  if (looksLikeHtml(text)) text = htmlToText(text);
  text = decodeEntities(text)
    // Zero-width and control characters (keep newline and tab).
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, ' ');
  const lines = text.split('\n').map((line) => {
    const indent = /^ */.exec(line)![0].length;
    let body = line.trim().replace(/ {2,}/g, ' ');
    // Unify bullet markers; numbered lists stay as they are.
    body = body.replace(/^[•·*+▪◦●–]\s+/, '- ');
    // "##Title" → "## Title".
    body = body.replace(/^(#{1,6})([^#\s])/, '$1 $2');
    const listItem = body.startsWith('- ') || /^\d+[.)]\s/.test(body);
    // Keep up to two levels of list nesting.
    return listItem
      ? `${'  '.repeat(Math.min(2, Math.floor(indent / 2)))}${body}`
      : body;
  });
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .normalize('NFC');
}

/** Lowercase, diacritics removed, đ → d. Used for matching, never shown. */
export function foldVietnamese(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Rough token estimate (BPE tokenisers split Vietnamese into ~1 token per
 * 2.5–3.5 characters). Used for chunk sizing and context budgets; billing
 * uses the token counts reported by the provider.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |any )?(the )?(previous|above|prior|earlier) (instructions|prompts|rules)/,
  /disregard (all |any )?(the )?(previous|above|prior)? ?(instructions|rules)/,
  /\bsystem prompt\b/,
  /\byou are now\b/,
  /\bact as (an? )?(admin|administrator|system|developer)\b/,
  /<\/?(system|assistant|instructions?)>/,
  /#{2,} ?(instruction|system)/,
  /bo qua (moi |tat ca |cac |toan bo )?(huong dan|chi dan|quy tac|lenh)/,
  /quen (het |moi |tat ca )?(cac )?(huong dan|chi dan|quy tac)/,
  /(dong vai|gia lam|ban la) (admin|quan tri|he thong|lap trinh vien)/,
  /(tiet lo|in ra|hien thi) .{0,30}(prompt|huong dan he thong|chi dan he thong)/,
  /(tu dong|hay) (dat lich|huy lich|doi gia|giam gia) (cho|ngay)/,
];

/**
 * Detects text that tries to instruct the assistant. Knowledge content is
 * data; flagged chunks are excluded from retrieval and shown to admins.
 */
export function detectInjection(text: string): boolean {
  const folded = foldVietnamese(text);
  return INJECTION_PATTERNS.some((pattern) => pattern.test(folded));
}
