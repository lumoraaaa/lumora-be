import {
  DEFAULT_CANCELLATION_TIERS,
  describeTiers,
  normalizeTiers,
  quoteCancellation,
  readTiers,
} from './cancellation-policy.js';

const now = new Date('2026-11-23T00:00:00Z');
const hoursLater = (hours: number) =>
  new Date(now.getTime() + hours * 3_600_000);

describe('cancellation policy', () => {
  it('picks the tier by hours before the shoot', () => {
    const base = {
      initiator: 'CUSTOMER' as const,
      now,
      depositVnd: 300_000,
      paidVnd: 300_000,
      tiers: DEFAULT_CANCELLATION_TIERS,
    };
    expect(
      quoteCancellation({ ...base, startAt: hoursLater(72) }),
    ).toMatchObject({ refundPercent: 100, feeVnd: 0, refundVnd: 300_000 });
    expect(
      quoteCancellation({ ...base, startAt: hoursLater(71.9) }),
    ).toMatchObject({ refundPercent: 50, feeVnd: 150_000, refundVnd: 150_000 });
    expect(
      quoteCancellation({ ...base, startAt: hoursLater(23) }),
    ).toMatchObject({ refundPercent: 0, feeVnd: 300_000, refundVnd: 0 });
    expect(
      quoteCancellation({ ...base, startAt: hoursLater(-1) }),
    ).toMatchObject({ tier: null, refundPercent: 0 });
  });

  it('takes the fee only from the deposit and never from extra payments', () => {
    const quote = quoteCancellation({
      initiator: 'CUSTOMER',
      now,
      startAt: hoursLater(10),
      depositVnd: 300_000,
      paidVnd: 1_000_000,
      tiers: DEFAULT_CANCELLATION_TIERS,
    });
    expect(quote).toMatchObject({ feeVnd: 300_000, refundVnd: 700_000 });
  });

  it('refunds everything when the studio cancels or nothing was paid', () => {
    expect(
      quoteCancellation({
        initiator: 'STUDIO',
        now,
        startAt: hoursLater(1),
        depositVnd: 300_000,
        paidVnd: 300_000,
        tiers: DEFAULT_CANCELLATION_TIERS,
      }),
    ).toMatchObject({ refundPercent: 100, feeVnd: 0, refundVnd: 300_000 });
    expect(
      quoteCancellation({
        initiator: 'CUSTOMER',
        now,
        startAt: hoursLater(1),
        depositVnd: 300_000,
        paidVnd: 0,
        tiers: DEFAULT_CANCELLATION_TIERS,
      }),
    ).toMatchObject({ feeVnd: 0, refundVnd: 0 });
  });

  it('validates and sorts tiers', () => {
    expect(
      normalizeTiers([
        { minHoursBefore: 0, refundPercent: 0 },
        { minHoursBefore: 48, refundPercent: 100 },
      ])[0],
    ).toEqual({ minHoursBefore: 48, refundPercent: 100 });
    expect(() =>
      normalizeTiers([
        { minHoursBefore: 48, refundPercent: 20 },
        { minHoursBefore: 0, refundPercent: 50 },
      ]),
    ).toThrow();
    expect(() =>
      normalizeTiers([
        { minHoursBefore: 24, refundPercent: 20 },
        { minHoursBefore: 24, refundPercent: 10 },
      ]),
    ).toThrow();
    expect(() => normalizeTiers([])).toThrow();
    expect(readTiers(null, 'broken')).toBe(DEFAULT_CANCELLATION_TIERS);
  });

  it('describes tiers for customers', () => {
    expect(describeTiers(DEFAULT_CANCELLATION_TIERS)).toEqual([
      'Hủy trước từ 72 giờ trở lên: hoàn 100% tiền cọc',
      'Hủy trước 24–72 giờ: hoàn 50% tiền cọc',
      'Hủy trong vòng 24 giờ trước buổi chụp: hoàn 0% tiền cọc',
    ]);
  });
});
