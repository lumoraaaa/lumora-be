import {
  isInScope,
  readScopeLevel,
  SCOPE_CATEGORIES,
  SCOPE_LEVELS,
  scopePromptSection,
  scopeRefusal,
  ScopeTagParser,
  type ScopeCategory,
  type ScopeLevel,
} from './scope.js';

const feed = (parser: ScopeTagParser, chunks: string[]) => {
  let out = '';
  const pending: number[] = [];
  chunks.forEach((chunk, index) => {
    const passed = parser.push(chunk);
    if (passed === null) pending.push(index);
    else out += passed;
  });
  return { out: out + parser.end(), pending };
};

describe('scope policy', () => {
  const allowed: Record<ScopeLevel, ScopeCategory[]> = {
    FREE: ['STUDIO', 'SOCIAL', 'PHOTOGRAPHY', 'GENERAL', 'COMPLEX'],
    FLEXIBLE: ['STUDIO', 'SOCIAL', 'PHOTOGRAPHY', 'GENERAL'],
    BALANCED: ['STUDIO', 'SOCIAL', 'PHOTOGRAPHY'],
    STRICT: ['STUDIO', 'SOCIAL'],
  };

  it.each(SCOPE_LEVELS)('%s allows exactly its categories', (level) => {
    for (const category of SCOPE_CATEGORIES)
      expect(isInScope(level, category)).toBe(
        allowed[level].includes(category),
      );
  });

  it('lets an unclassified message through at every level', () => {
    for (const level of SCOPE_LEVELS) expect(isInScope(level, null)).toBe(true);
  });

  it('falls back to BALANCED for unknown stored values', () => {
    expect(readScopeLevel('STRICT')).toBe('STRICT');
    expect(readScopeLevel('strict')).toBe('BALANCED');
    expect(readScopeLevel(undefined)).toBe('BALANCED');
  });

  it('describes the configured level in the prompt and keeps security rules level-independent', () => {
    expect(scopePromptSection('STRICT')).toContain(
      'Chỉ hỗ trợ STUDIO và SOCIAL cơ bản',
    );
    expect(scopePromptSection('FREE')).toContain('Được trả lời mọi nhóm');
    for (const level of SCOPE_LEVELS)
      expect(scopePromptSection(level)).toContain(
        'bảo mật ở trên áp dụng ở mọi mức',
      );
  });
});

describe('ScopeTagParser', () => {
  it('holds text until the tag is complete, then strips it', () => {
    const parser = new ScopeTagParser();
    const { out, pending } = feed(parser, [
      '[[sco',
      'pe:STUD',
      'IO]] Chào',
      ' bạn',
    ]);
    expect(pending).toEqual([0, 1]);
    expect(parser.category).toBe('STUDIO');
    expect(out).toBe('Chào bạn');
  });

  it('accepts leading whitespace and lower-case values', () => {
    const parser = new ScopeTagParser();
    expect(feed(parser, ['\n[[scope: general ]]\nĐáp án']).out).toBe('Đáp án');
    expect(parser.category).toBe('GENERAL');
  });

  it('passes untagged text through at once', () => {
    const parser = new ScopeTagParser();
    expect(parser.push('Xin chào')).toBe('Xin chào');
    expect(parser.done).toBe(true);
    expect(parser.category).toBeNull();
  });

  it('treats an unknown tag value as unclassified', () => {
    const parser = new ScopeTagParser();
    expect(feed(parser, ['[[scope:WEATHER]] Trời đẹp']).out).toBe('Trời đẹp');
    expect(parser.category).toBeNull();
  });

  it('gives up on a tag that never closes', () => {
    const parser = new ScopeTagParser();
    const long = `[[scope:${'x'.repeat(60)}`;
    expect(parser.push(long)).toBe(long);
    expect(parser.category).toBeNull();
  });

  it('releases a dangling prefix when the stream ends', () => {
    const parser = new ScopeTagParser();
    expect(parser.push('[[')).toBeNull();
    expect(parser.end()).toBe('[[');
  });

  it('assumes a category when the reply starts with a tool call', () => {
    const parser = new ScopeTagParser();
    parser.assume('STUDIO');
    expect(parser.category).toBe('STUDIO');
    expect(parser.push('[[scope:COMPLEX]]')).toBe('[[scope:COMPLEX]]');
    expect(parser.category).toBe('STUDIO');
  });
});

describe('scopeRefusal', () => {
  it('invites the customer back to the booking in progress', () => {
    const reply = scopeRefusal('STRICT', {
      packageName: 'Gói gia đình',
      date: '2026-12-24',
    });
    expect(reply.text).toContain('gói Gói gia đình, ngày 24/12/2026');
    expect(reply.quickReplies).toContain('Báo giá gói này');
  });

  it('offers the main services when nothing is chosen yet', () => {
    const reply = scopeRefusal('BALANCED', {});
    expect(reply.text).toContain('tư vấn gói chụp');
    expect(reply.quickReplies).toEqual([
      'Tư vấn gói chụp',
      'Xem lịch trống',
      'Liên hệ studio',
    ]);
  });
});
