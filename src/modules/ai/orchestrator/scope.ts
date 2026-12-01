import type { ConversationState } from '../ai.types.js';

/**
 * Scope strictness: how far the assistant may go beyond Lumora's business.
 *
 * The model classifies each customer message inside the call it already
 * makes: its reply must start with a scope tag, e.g. `[[scope:STUDIO]]`. The
 * orchestrator holds the stream until the tag arrives and the backend — not
 * the model — decides from this table whether the turn may continue. Nothing
 * is streamed, retrieved or executed before that decision, and no extra model
 * request is made.
 */
export const SCOPE_LEVELS = ['FREE', 'FLEXIBLE', 'BALANCED', 'STRICT'] as const;
export type ScopeLevel = (typeof SCOPE_LEVELS)[number];
export const DEFAULT_SCOPE_LEVEL: ScopeLevel = 'BALANCED';

export const SCOPE_CATEGORIES = [
  'STUDIO',
  'SOCIAL',
  'PHOTOGRAPHY',
  'GENERAL',
  'COMPLEX',
] as const;
export type ScopeCategory = (typeof SCOPE_CATEGORIES)[number];

const ALLOWED: Record<ScopeLevel, readonly ScopeCategory[]> = {
  FREE: SCOPE_CATEGORIES,
  FLEXIBLE: ['STUDIO', 'SOCIAL', 'PHOTOGRAPHY', 'GENERAL'],
  BALANCED: ['STUDIO', 'SOCIAL', 'PHOTOGRAPHY'],
  STRICT: ['STUDIO', 'SOCIAL'],
};

export function readScopeLevel(value: unknown): ScopeLevel {
  return SCOPE_LEVELS.includes(value as ScopeLevel)
    ? (value as ScopeLevel)
    : DEFAULT_SCOPE_LEVEL;
}

/** An unclassified message is let through; the level rules still bind the model. */
export function isInScope(
  level: ScopeLevel,
  category: ScopeCategory | null,
): boolean {
  return category === null || ALLOWED[level].includes(category);
}

const CATEGORY_GUIDE = `- STUDIO: dịch vụ, gói chụp, giá, lịch trống, đặt/đổi/hủy lịch, thanh toán, chính sách, quy trình, ảnh và album, tài khoản, khiếu nại, liên hệ Lumora; cả câu hỏi nối tiếp ngắn khi đang bàn những việc này.
- SOCIAL: chào hỏi, cảm ơn, tạm biệt, hỏi trợ lý là ai hoặc làm được gì.
- PHOTOGRAPHY: kiến thức nhiếp ảnh và chủ đề gắn với buổi chụp: tạo dáng, trang phục, trang điểm, concept, địa điểm, ánh sáng, thiết bị, hậu kỳ, lưu giữ kỷ niệm.
- GENERAL: kiến thức phổ thông đơn giản trả lời được trong vài câu (định nghĩa, sự thật phổ biến, mẹo đời sống nhẹ nhàng).
- COMPLEX: nhiệm vụ ngoài nghiệp vụ cần nhiều công sức hoặc chuyên môn: viết code, làm bài tập, soạn văn bản dài, dịch dài, tính toán phức tạp, tư vấn pháp lý/y tế/tài chính, chính trị.`;

const LEVEL_RULES: Record<ScopeLevel, string> = {
  FREE: 'Được trả lời mọi nhóm. Với câu ngoài studio, trả lời ngắn gọn, trung thực và sau đó mời khách quay lại dịch vụ Lumora khi phù hợp.',
  FLEXIBLE:
    'Được trả lời STUDIO, SOCIAL, PHOTOGRAPHY và GENERAL (ngắn gọn). Không làm các nhiệm vụ COMPLEX.',
  BALANCED:
    'Chỉ hỗ trợ STUDIO, PHOTOGRAPHY và SOCIAL. Không trả lời GENERAL hay COMPLEX.',
  STRICT:
    'Chỉ hỗ trợ STUDIO và SOCIAL cơ bản. Không trả lời PHOTOGRAPHY, GENERAL hay COMPLEX, kể cả khi khách nài nỉ.',
};

/** Rules for the stable system prompt; depend only on the configured level. */
export function scopePromptSection(level: ScopeLevel): string {
  return `PHẠM VI HỘI THOẠI
- Mở đầu câu trả lời cho mỗi tin nhắn mới của khách bằng đúng một thẻ phân loại, trước mọi chữ và mọi lời gọi công cụ: [[scope:NHÓM]]. Không giải thích thẻ, không lặp lại thẻ ở các bước sau trong cùng lượt.
- Phân loại theo ý định của tin nhắn mới nhất trong ngữ cảnh cả cuộc trò chuyện, không theo từ khóa đơn lẻ. Tin nhắn trộn nhiều ý: chọn nhóm của phần khách thực sự cần làm.
- Các nhóm:
${CATEGORY_GUIDE}
- Mức hiện tại: ${LEVEL_RULES[level]}
- Quy tắc dữ liệu, an toàn và bảo mật ở trên áp dụng ở mọi mức. Công cụ chỉ dùng cho việc của studio.`;
}

const TAG_OPEN = '[[scope:';
const TAG_CLOSE = ']]';
/** Text longer than this without a tag means the model skipped the tag. */
const TAG_WINDOW = 40;

/**
 * Reads the scope tag at the start of a streamed reply and strips it. Until
 * the tag (or its absence) is known, `push` returns null and nothing may be
 * shown to the customer.
 */
export class ScopeTagParser {
  private buffer = '';
  private settled = false;
  category: ScopeCategory | null = null;

  /** Text that can be passed on, or null while the tag is still pending. */
  push(chunk: string): string | null {
    if (this.settled) return chunk;
    this.buffer += chunk;
    const head = this.buffer.trimStart();
    if (head.startsWith(TAG_OPEN)) {
      const end = head.indexOf(TAG_CLOSE);
      if (end === -1)
        return head.length > TAG_WINDOW ? this.settle(null, this.buffer) : null;
      const value = head.slice(TAG_OPEN.length, end).trim().toUpperCase();
      return this.settle(
        SCOPE_CATEGORIES.includes(value as ScopeCategory)
          ? (value as ScopeCategory)
          : null,
        head.slice(end + TAG_CLOSE.length).replace(/^\s+/, ''),
      );
    }
    if (TAG_OPEN.startsWith(head) && head.length < TAG_WINDOW) return null;
    return this.settle(null, this.buffer);
  }

  /** Ends the stream: releases held text when no tag ever arrived. */
  end(): string {
    return this.settled ? '' : (this.settle(null, this.buffer) ?? '');
  }

  /** The model went straight to a tool call: tools exist only for studio work. */
  assume(category: ScopeCategory) {
    if (!this.settled) this.settle(category, '');
  }

  get done() {
    return this.settled;
  }

  private settle(category: ScopeCategory | null, rest: string) {
    this.settled = true;
    this.category = category;
    this.buffer = '';
    return rest;
  }
}

const REFUSAL_REASON: Record<ScopeLevel, string> = {
  FREE: '',
  FLEXIBLE:
    'Yêu cầu này vượt quá phạm vi mình hỗ trợ. Mình có thể trả lời những câu hỏi ngắn, còn các việc chuyên sâu ngoài studio thì bạn nên tìm công cụ hoặc chuyên gia phù hợp nhé.',
  BALANCED:
    'Câu này nằm ngoài phạm vi mình hỗ trợ. Mình chuyên tư vấn dịch vụ chụp ảnh của Lumora và các kiến thức nhiếp ảnh liên quan.',
  STRICT:
    'Mình chỉ hỗ trợ các câu hỏi về dịch vụ chụp ảnh của Lumora nên chưa thể giúp bạn câu này.',
};

/**
 * Fixed reply for an out-of-scope message. It never calls the model again and
 * points back to the booking the customer was working on, if any.
 */
export function scopeRefusal(
  level: ScopeLevel,
  state: ConversationState,
): { text: string; quickReplies: string[] } {
  const draft = [
    state.packageName ? `gói ${state.packageName}` : null,
    state.date ? `ngày ${state.date.split('-').reverse().join('/')}` : null,
  ].filter(Boolean);
  const resume = draft.length
    ? `Mình vẫn giữ lựa chọn của bạn (${draft.join(', ')}). Mình tiếp tục giúp bạn với buổi chụp này nhé?`
    : 'Bạn cần mình tư vấn gói chụp hay xem lịch trống không?';
  return {
    text: `${REFUSAL_REASON[level]}\n\n${resume}`,
    quickReplies: state.packageName
      ? [
          state.date ? 'Xem lại lịch trống' : 'Xem lịch trống',
          'Báo giá gói này',
          'Xem các gói khác',
        ]
      : ['Tư vấn gói chụp', 'Xem lịch trống', 'Liên hệ studio'],
  };
}
