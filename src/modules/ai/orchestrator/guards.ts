/**
 * Text safety helpers for the assistant: masking personal data before
 * storage, checking that numbers in a reply come from tool results, and
 * stripping the quick-reply line the model may append.
 */

const MASK = '[đã ẩn]';

/** Masks emails, phone numbers and long digit runs (bank accounts, IDs). */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, MASK)
    .replace(/(?<![\w])(\+?84|0)(?:[\s.-]?\d){8,10}(?![\w])/g, MASK)
    .replace(/(?<!\d)\d(?:[\s-]?\d){8,18}(?!\d)/g, MASK);
}

/** VND amounts mentioned in free text, normalised to integers. */
export function extractAmounts(text: string): number[] {
  const amounts: number[] = [];
  const lower = text.toLowerCase();
  for (const match of lower.matchAll(
    /(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(?:₫|đ\b|đồng|vnđ|vnd)/g,
  ))
    amounts.push(Number(match[1].replace(/[.,]/g, '')));
  for (const match of lower.matchAll(/(\d+(?:[.,]\d+)?)\s*(triệu|tr\b)/g))
    amounts.push(Math.round(Number(match[1].replace(',', '.')) * 1_000_000));
  for (const match of lower.matchAll(/(\d+(?:[.,]\d+)?)\s*(k\b|nghìn|ngàn)/g))
    amounts.push(Math.round(Number(match[1].replace(',', '.')) * 1_000));
  return amounts;
}

/** Clock times ("09:00", "9h30", "14h") mentioned in free text, as minutes of day. */
export function extractTimes(text: string): number[] {
  const times: number[] = [];
  for (const match of text
    .toLowerCase()
    .matchAll(/\b([01]?\d|2[0-3])(?::|h)([0-5]\d)?\b/g))
    times.push(Number(match[1]) * 60 + Number(match[2] ?? 0));
  return times;
}

/** Collects every number in tool outputs so reply amounts can be checked. */
export function collectNumbers(
  value: unknown,
  into = new Set<number>(),
): Set<number> {
  if (typeof value === 'number' && Number.isFinite(value)) into.add(value);
  else if (typeof value === 'string') {
    for (const amount of extractAmounts(value)) into.add(amount);
    for (const match of value.matchAll(/\d{1,3}(?:\.\d{3})+/g))
      into.add(Number(match[0].replace(/\./g, '')));
  } else if (Array.isArray(value))
    for (const item of value) collectNumbers(item, into);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) collectNumbers(item, into);
  return into;
}

export function collectTimes(
  value: unknown,
  into = new Set<number>(),
): Set<number> {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\b([01]\d|2[0-3]):([0-5]\d)\b/g))
      into.add(Number(match[1]) * 60 + Number(match[2]));
    // ISO timestamps with the Vietnam offset carry local clock time.
    for (const match of value.matchAll(
      /T([01]\d|2[0-3]):([0-5]\d):\d{2}\+07:00/g,
    ))
      into.add(Number(match[1]) * 60 + Number(match[2]));
  } else if (Array.isArray(value))
    for (const item of value) collectTimes(item, into);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) collectTimes(item, into);
  return into;
}

const EXECUTION_CLAIMS =
  /(đã (đặt|tạo|giữ|xác nhận) (lịch|đơn|chỗ|slot)|đã (hủy|huỷ) (lịch|đơn)|đã đổi lịch|đặt lịch thành công|giữ chỗ cho bạn)/i;

export type GroundingInput = {
  reply: string;
  /** Tool outputs and user messages of the conversation (allowed sources). */
  sources: unknown[];
  /** Whether a booking/cancel/reschedule actually ran in this turn. */
  executedAction: boolean;
};

/**
 * Returns flags for amounts or times the reply states that no tool result or
 * customer message contains, and for claims that a booking action ran.
 */
export function groundingFlags(input: GroundingInput): string[] {
  const flags: string[] = [];
  const numbers = new Set<number>();
  const times = new Set<number>();
  for (const source of input.sources) {
    collectNumbers(source, numbers);
    collectTimes(source, times);
    if (typeof source === 'string')
      for (const time of extractTimes(source)) times.add(time);
  }
  const unknownAmounts = extractAmounts(input.reply).filter(
    (amount) => !numbers.has(amount),
  );
  if (unknownAmounts.length)
    flags.push(`UNGROUNDED_AMOUNT:${unknownAmounts.slice(0, 3).join(',')}`);
  const unknownTimes = extractTimes(input.reply).filter(
    (time) => !times.has(time),
  );
  if (unknownTimes.length)
    flags.push(
      `UNGROUNDED_TIME:${unknownTimes
        .slice(0, 3)
        .map(
          (time) =>
            `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`,
        )
        .join(',')}`,
    );
  if (!input.executedAction && EXECUTION_CLAIMS.test(input.reply))
    flags.push('UNEXECUTED_ACTION_CLAIM');
  return flags;
}

export const QUICK_REPLY_PREFIX = 'GỢI Ý:';

/**
 * Streams model text through while holding back a trailing
 * "GỢI Ý: a | b | c" line, which becomes quick-reply chips instead.
 */
export class QuickReplyFilter {
  private line = '';
  private visible = '';
  private suggestions: string[] = [];

  /** Returns the text that can be shown now. */
  push(chunk: string): string {
    let out = '';
    for (const char of chunk) {
      if (char === '\n') {
        out += this.flushLine(true);
        continue;
      }
      this.line += char;
      const trimmed = this.line.trimStart();
      // Hold the line while it could still be the suggestion prefix.
      if (!(
        QUICK_REPLY_PREFIX.startsWith(trimmed) ||
        trimmed.startsWith(QUICK_REPLY_PREFIX)
      )) {
        out += this.line;
        this.visible += this.line;
        this.line = '';
      }
    }
    return out;
  }

  /** Ends the stream; returns any held text that turned out to be visible. */
  end(): string {
    return this.flushLine(false);
  }

  get text() {
    return this.visible.trimEnd();
  }

  get quickReplies() {
    return this.suggestions;
  }

  private flushLine(newline: boolean): string {
    const trimmed = this.line.trim();
    if (trimmed.startsWith(QUICK_REPLY_PREFIX)) {
      this.suggestions = trimmed
        .slice(QUICK_REPLY_PREFIX.length)
        .split('|')
        .map((item) => item.trim().replace(/^["“]|["”]$/g, ''))
        .filter((item) => item.length >= 2 && item.length <= 60)
        .slice(0, 4);
      this.line = '';
      return '';
    }
    const out = this.line + (newline ? '\n' : '');
    this.visible += out;
    this.line = '';
    return out;
  }
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

/** Topics that must be answered from the studio's knowledge base. */
const KNOWLEDGE_TOPICS = [
  'chinh sach',
  'quy dinh',
  'dieu kien',
  'dieu khoan',
  'huy lich',
  'huy don',
  'huy hen',
  'neu huy',
  'muon huy',
  'doi lich',
  'doi ngay',
  'doi gio',
  'hoan tien',
  'hoan lai',
  'dat coc',
  'tien coc',
  'coc',
  'thanh toan',
  'tra tien',
  'chuyen khoan',
  'ban giao',
  'nhan anh',
  'giao anh',
  'chinh sua',
  'sua anh',
  'chon anh',
  'hau ky',
  'anh goc',
  'file goc',
  'quy trinh',
  'cac buoc',
  'chuan bi',
  'trang phuc',
  'mac gi',
  'mac do',
  'concept',
  'tao dang',
  'cam ket',
  'chon nhiep anh gia',
  'nhiep anh gia nao',
  'chua xac nhan',
  'chua duoc xac nhan',
  'den tre',
  'tre gio',
  'den muon',
  'khong den',
  'thu cung',
  'meo',
  'troi mua',
  'thoi tiet',
  'trang diem',
  'makeup',
  'thue do',
  'thue vay',
  'nguoi di cung',
  'raw',
  'anh gap',
  'trong ngay',
  'luu tru',
  'tai anh',
  'retouch',
  'keo dai',
  'them gio',
  'doi goi',
  'chuyen nham',
  'chua ghi nhan',
  'hoa don',
  'khuyen mai',
  'giam gia',
  'mang xa hoi',
  'dang anh',
  'rieng tu',
  'bao mat',
  'khieu nai',
  'hai long',
  'quen do',
  'chi nhanh',
  'tre em',
  'be khoc',
  'luu y',
];

/** Whether a customer message asks about policy, process or preparation. */
export function needsKnowledge(text: string): boolean {
  const folded = ` ${fold(text).replace(/[^a-z0-9]+/g, ' ')} `;
  return KNOWLEDGE_TOPICS.some((topic) => folded.includes(` ${topic} `));
}

type CitationSource = {
  citationId: string;
  documentId: string;
  title: string;
  category: string;
  url: string | null;
};

/**
 * Keeps citation markers ([K1], [K1, K2]) that point to passages retrieved
 * in this turn, removes the others, and builds the "sources" block from the
 * cited documents (or, when nothing is cited, the documents consulted).
 */
export function applyCitations(
  text: string,
  sources: Map<string, CitationSource>,
) {
  const invalid: string[] = [];
  const order: string[] = [];
  const cleaned = text
    .replace(/\s?\[(K\d+(?:\s*[,;]\s*K\d+)*)\]/g, (match, group: string) => {
      const ids = group.split(/\s*[,;]\s*/);
      const valid = ids.filter((id) => sources.has(id));
      invalid.push(...ids.filter((id) => !sources.has(id)));
      for (const id of valid) if (!order.includes(id)) order.push(id);
      return valid.length
        ? `${match.startsWith(' ') ? ' ' : ''}${valid.map((id) => `[${id}]`).join('')}`
        : '';
    })
    .replace(/[ \t]+([.,;:!?])/g, '$1');
  const byDocument = new Map<
    string,
    {
      citationIds: string[];
      documentId: string;
      title: string;
      category: string;
      url: string | null;
    }
  >();
  const cited = order.length > 0;
  const ids = cited ? order : [...sources.keys()];
  for (const id of ids) {
    const source = sources.get(id)!;
    const entry = byDocument.get(source.documentId);
    if (entry) entry.citationIds.push(id);
    else
      byDocument.set(source.documentId, {
        citationIds: [id],
        documentId: source.documentId,
        title: source.title,
        category: source.category,
        url: source.url,
      });
  }
  const items = [...byDocument.values()].slice(0, cited ? 8 : 3);
  return {
    text: cleaned,
    invalid,
    sourcesBlock: items.length
      ? { v: 1 as const, type: 'sources' as const, cited, items }
      : null,
  };
}
