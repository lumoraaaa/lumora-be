import type {
  LlmProvider,
  LlmRequest,
  LlmStreamEvent,
} from './llm-provider.js';

type FakeToolCall = { name: string; input: unknown };

/** Text, tool calls, or text followed by tool calls (as real models stream). */
export type FakeStep =
  | { text: string; toolCalls?: FakeToolCall[] }
  | { text?: string; toolCalls: FakeToolCall[] }
  | { error: Error };

/** Decides the next step from the request; used by tests and local demos. */
export type FakeScript = (request: LlmRequest) => FakeStep;

const lastUserText = (request: LlmRequest) => {
  const last = request.messages.at(-1);
  if (last?.role !== 'user') return '';
  return last.content
    .filter((part) => part.type === 'text')
    .map((part) => (part as { text: string }).text)
    .join(' ');
};

/**
 * Default local script: shows the package list once, then answers with a
 * fixed sentence. Lets developers exercise the widget without an API key.
 */
export const demoScript: FakeScript = (request) => {
  const last = request.messages.at(-1);
  const result = last?.content.find((part) => part.type === 'tool_result') as
    | {
        output: {
          ok?: boolean;
          data?: {
            found?: boolean;
            results?: {
              citationId: string;
              documentTitle: string;
              content: { untrusted_text: string };
            }[];
          };
        };
      }
    | undefined;
  if (result) {
    const called = request.messages
      .flatMap((message) => message.content)
      .filter((part) => part.type === 'tool_call')
      .at(-1) as { name: string } | undefined;
    if (called?.name === 'search_studio_knowledge') {
      const top = result.output.data?.results?.[0];
      // Demo mode quotes the top passage verbatim with its citation.
      return {
        text: top
          ? `Theo tài liệu "${top.documentTitle}" của studio: ${top.content.untrusted_text
              .replace(/^#+ .*\n+/gm, '')
              .replace(/\s+/g, ' ')
              .slice(0, 320)
              .trim()} [${top.citationId}]\n\n(Chế độ demo: chưa kết nối mô hình AI thật.)`
          : 'Mình chưa tìm thấy thông tin chính thức về nội dung này trong tài liệu của studio. Bạn có thể liên hệ studio để được hỗ trợ. (Chế độ demo.)',
      };
    }
    return {
      text:
        called?.name === 'request_human_support'
          ? 'Bạn có thể liên hệ studio qua thông tin bên dưới (chế độ demo, chưa kết nối mô hình AI thật).'
          : 'Đây là các gói chụp đang mở tại Lumora (chế độ demo, chưa kết nối mô hình AI thật). Bạn muốn xem lịch trống của gói nào?\nGỢI Ý: Xem lịch trống | Liên hệ studio',
    };
  }
  const text = lastUserText(request).toLowerCase();
  if (request.toolChoice)
    return {
      toolCalls: [
        {
          name: request.toolChoice.name,
          input: { query: lastUserText(request) },
        },
      ],
    };
  if (/(liên hệ|nhân viên|địa chỉ|số điện thoại)/.test(text))
    return {
      toolCalls: [
        {
          name: 'request_human_support',
          input: { reason: 'Khách hỏi thông tin liên hệ' },
        },
      ],
    };
  return { toolCalls: [{ name: 'search_packages', input: { limit: 4 } }] };
};

let sequence = 0;

export class FakeProvider implements LlmProvider {
  readonly id = 'fake';
  readonly configured = true;

  constructor(public script: FakeScript = demoScript) {}

  async *stream(request: LlmRequest): AsyncIterable<LlmStreamEvent> {
    const step = this.script(request);
    if ('error' in step) throw step.error;
    const usage = {
      inputTokens: 1000,
      outputTokens: 50,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
    };
    for (const chunk of step.text?.match(/.{1,24}/gsu) ?? [])
      yield { type: 'text_delta', text: chunk };
    for (const call of step.toolCalls ?? [])
      yield {
        type: 'tool_call',
        id: `fake_${++sequence}`,
        name: call.name,
        input: call.input,
      };
    yield {
      type: 'done',
      finishReason: step.toolCalls?.length ? 'tool_use' : 'end',
      usage,
    };
  }
}
