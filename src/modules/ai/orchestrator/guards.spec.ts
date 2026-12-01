import {
  applyCitations,
  extractAmounts,
  needsKnowledge,
  extractTimes,
  groundingFlags,
  QuickReplyFilter,
  redact,
} from './guards.js';

describe('redact', () => {
  it('masks emails, phone numbers and account numbers', () => {
    expect(redact('Email mình là an.nguyen@gmail.com, sđt 0912 345 678')).toBe(
      'Email mình là [đã ẩn], sđt [đã ẩn]',
    );
    expect(redact('STK 1903 5555 1234 5678 Techcombank')).toBe(
      'STK [đã ẩn] Techcombank',
    );
    expect(redact('+84 912345678')).toBe('[đã ẩn]');
  });

  it('keeps prices, dates and times readable', () => {
    expect(redact('Gói 2.500.000 ₫ lúc 09:00 ngày 05/12/2026')).toBe(
      'Gói 2.500.000 ₫ lúc 09:00 ngày 05/12/2026',
    );
  });
});

describe('grounding', () => {
  it('reads Vietnamese money and time formats', () => {
    expect(
      extractAmounts('khoảng 3 triệu, gói 2.500.000 ₫, thêm 450k, 1,2tr'),
    ).toEqual([2_500_000, 3_000_000, 1_200_000, 450_000]);
    expect(extractTimes('9h, 14h30 hoặc 09:00')).toEqual([540, 870, 540]);
  });

  it('accepts amounts and times present in tool results or the customer message', () => {
    expect(
      groundingFlags({
        reply:
          'Gói Gia đình ấm áp 2.500.000 ₫ còn 09:00–11:00, vừa ngân sách 3 triệu của bạn.',
        sources: [
          'Ngân sách khoảng 3 triệu',
          {
            priceVnd: 2_500_000,
            slots: [
              { label: '09:00–11:00', startAt: '2026-12-05T09:00:00+07:00' },
            ],
          },
        ],
        executedAction: false,
      }),
    ).toEqual([]);
  });

  it('flags invented prices, times and booking claims', () => {
    expect(
      groundingFlags({
        reply: 'Mình đã đặt lịch cho bạn lúc 15:30, giá ưu đãi 1.990.000 ₫.',
        sources: [{ priceVnd: 2_500_000, slots: [{ label: '09:00–11:00' }] }],
        executedAction: false,
      }),
    ).toEqual([
      'UNGROUNDED_AMOUNT:1990000',
      'UNGROUNDED_TIME:15:30',
      'UNEXECUTED_ACTION_CLAIM',
    ]);
  });
});

describe('QuickReplyFilter', () => {
  it('streams text and turns the trailing suggestion line into chips', () => {
    const filter = new QuickReplyFilter();
    let shown = '';
    for (const chunk of [
      'Bạn muốn xem ',
      'lịch ngày nào?\nGỢ',
      'I Ý: Thứ Bảy | Chủ nhật',
      ' | Tuần sau',
    ])
      shown += filter.push(chunk);
    shown += filter.end();
    expect(shown).toBe('Bạn muốn xem lịch ngày nào?\n');
    expect(filter.text).toBe('Bạn muốn xem lịch ngày nào?');
    expect(filter.quickReplies).toEqual(['Thứ Bảy', 'Chủ nhật', 'Tuần sau']);
  });

  it('releases a held line that is not a suggestion', () => {
    const filter = new QuickReplyFilter();
    let shown = filter.push('G');
    expect(shown).toBe('');
    shown += filter.push('ói này phù hợp.');
    expect(shown).toBe('Gói này phù hợp.');
    expect(filter.quickReplies).toEqual([]);
  });
});

describe('knowledge intent and citations', () => {
  it('detects policy and process questions, with or without diacritics', () => {
    expect(needsKnowledge('Chính sách hủy lịch thế nào?')).toBe(true);
    expect(needsKnowledge('huy lich co mat phi khong')).toBe(true);
    expect(needsKnowledge('Bao lâu thì nhận ảnh? Chọn ảnh ra sao?')).toBe(true);
    expect(needsKnowledge('Nên mặc gì khi chụp gia đình')).toBe(true);
    expect(needsKnowledge('Gói chân dung giá bao nhiêu?')).toBe(false);
    expect(needsKnowledge('Thứ Bảy còn lịch trống không?')).toBe(false);
    expect(needsKnowledge('Mình mang theo thú cưng được không?')).toBe(true);
    expect(needsKnowledge('Đến muộn 30 phút thì sao?')).toBe(true);
    expect(needsKnowledge('Trời mưa có đổi được không')).toBe(true);
    expect(needsKnowledge('Có nhận file RAW không?')).toBe(true);
    expect(needsKnowledge('khong muon studio dang anh len mang')).toBe(true);
    expect(needsKnowledge('Mình chọn nhiếp ảnh gia được không?')).toBe(true);
    expect(
      needsKnowledge('Mình chuyển khoản rồi mà đơn chưa được xác nhận'),
    ).toBe(true);
    expect(needsKnowledge('Cho mình xem gói gia đình')).toBe(false);
    expect(needsKnowledge('Gói mẹ bầu còn lịch ngày mai không?')).toBe(false);
  });

  const sources = new Map([
    [
      'K1',
      {
        citationId: 'K1',
        documentId: 'd1',
        title: 'Chính sách hủy',
        category: 'Đổi và hủy',
        url: null,
      },
    ],
    [
      'K2',
      {
        citationId: 'K2',
        documentId: 'd1',
        title: 'Chính sách hủy',
        category: 'Đổi và hủy',
        url: null,
      },
    ],
    [
      'K3',
      {
        citationId: 'K3',
        documentId: 'd2',
        title: 'Quy trình',
        category: 'Quy trình',
        url: '/',
      },
    ],
  ]);

  it('keeps retrieved citations, drops invented ones and groups by document', () => {
    const result = applyCitations(
      'Hủy trước giờ chụp không mất phí [K2, K9]. Quy trình có 4 bước [K3] [K5].',
      sources,
    );
    expect(result.text).toBe(
      'Hủy trước giờ chụp không mất phí [K2]. Quy trình có 4 bước [K3].',
    );
    expect(result.invalid).toEqual(['K9', 'K5']);
    expect(result.sourcesBlock).toEqual({
      v: 1,
      type: 'sources',
      cited: true,
      items: [
        {
          citationIds: ['K2'],
          documentId: 'd1',
          title: 'Chính sách hủy',
          category: 'Đổi và hủy',
          url: null,
        },
        {
          citationIds: ['K3'],
          documentId: 'd2',
          title: 'Quy trình',
          category: 'Quy trình',
          url: '/',
        },
      ],
    });
  });

  it('lists consulted documents when the reply cites nothing', () => {
    const result = applyCitations(
      'Bạn xem thêm hướng dẫn của studio nhé.',
      sources,
    );
    expect(result.sourcesBlock).toMatchObject({
      cited: false,
      items: [
        { documentId: 'd1', citationIds: ['K1', 'K2'] },
        { documentId: 'd2' },
      ],
    });
    expect(
      applyCitations('Không có nguồn.', new Map()).sourcesBlock,
    ).toBeNull();
  });
});
