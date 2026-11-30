import {
  addDays,
  buildDateContext,
  dateLabel,
  dateTimeLabel,
  daysBetween,
  formatVnd,
  parseYmd,
  vietnamDate,
  vietnamIso,
} from './time.js';

const hours = {
  monday: '09:00-18:00',
  tuesday: '09:00-18:00',
  wednesday: '09:00-18:00',
  thursday: '09:00-18:00',
  friday: '09:00-18:00',
  saturday: '09:00-18:00',
};

describe('assistant time helpers', () => {
  it('uses the Vietnam calendar around UTC midnight', () => {
    // 29/11 20:05 in Vietnam is 13:05 UTC; 30/11 06:30 VN is 29/11 23:30 UTC.
    expect(vietnamDate(new Date('2026-11-29T13:05:00Z'))).toBe('2026-11-29');
    expect(vietnamDate(new Date('2026-11-29T23:30:00Z'))).toBe('2026-11-30');
    expect(vietnamIso(new Date('2026-12-05T02:00:00Z'))).toBe(
      '2026-12-05T09:00:00+07:00',
    );
    expect(dateTimeLabel(new Date('2026-12-05T02:00:00Z'))).toBe(
      '09:00, Thứ Bảy 05/12/2026',
    );
  });

  it('handles month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(daysBetween('2026-12-28', '2027-01-03')).toBe(6);
    expect(parseYmd('2026-02-30')).toBeNull();
    expect(dateLabel('2027-01-01')).toBe('Thứ Sáu 01/01/2027');
  });

  it('formats VND amounts', () => {
    expect(formatVnd(2_950_000)).toBe('2.950.000 ₫');
  });

  it('resolves the weekend and next week from a Sunday', () => {
    const text = buildDateContext(new Date('2026-11-29T13:05:00Z'), hours);
    expect(text).toContain('Hôm nay: Chủ nhật 29/11/2026 (studio nghỉ)');
    expect(text).toContain('Ngày mai: Thứ Hai 30/11/2026 (09:00–18:00)');
    expect(text).toContain(
      'Cuối tuần gần nhất: Thứ Bảy 05/12/2026 và Chủ nhật 06/12/2026.',
    );
    expect(text).toContain(
      'Tuần sau: Thứ Hai 30/11/2026 – Chủ nhật 06/12/2026.',
    );
  });

  it('treats today and tomorrow as the weekend on a Saturday', () => {
    const text = buildDateContext(new Date('2026-12-05T03:00:00Z'), hours);
    expect(text).toContain(
      'Cuối tuần gần nhất: Thứ Bảy 05/12/2026 và Chủ nhật 06/12/2026.',
    );
    expect(text).toContain('Tuần sau: Thứ Hai 07/12/2026');
  });

  it('starts next week on the following Monday from a Monday', () => {
    const text = buildDateContext(new Date('2026-11-30T03:00:00Z'), hours);
    expect(text).toContain(
      'Tuần sau: Thứ Hai 07/12/2026 – Chủ nhật 13/12/2026.',
    );
    expect(text).toContain('Cuối tuần gần nhất: Thứ Bảy 05/12/2026');
  });

  it('lists fourteen days with closed days marked', () => {
    const text = buildDateContext(new Date('2026-11-29T13:05:00Z'), hours);
    expect(
      text.split('\n').filter((line) => line.startsWith('- ')),
    ).toHaveLength(14);
    expect(text).toContain('- 2026-12-06: Chủ nhật 06/12/2026 (studio nghỉ)');
  });
});
