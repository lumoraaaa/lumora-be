import { BadRequestException } from '@nestjs/common';
import { computeBookingQuote, MAX_BOOKING_TOTAL_VND } from './booking-quote.js';

describe('computeBookingQuote', () => {
  it('adds every selected add-on to the package price', () => {
    expect(
      computeBookingQuote({ priceVnd: 2_500_000 }, [
        { id: 'a', name: 'Album mini', priceVnd: 450_000 },
        { id: 'b', name: 'In ảnh', priceVnd: 180_000 },
      ]),
    ).toEqual({
      basePriceVnd: 2_500_000,
      addOns: [
        { id: 'a', name: 'Album mini', priceVnd: 450_000 },
        { id: 'b', name: 'In ảnh', priceVnd: 180_000 },
      ],
      totalVnd: 3_130_000,
    });
  });

  it('returns the package price when no add-on is selected', () => {
    expect(computeBookingQuote({ priceVnd: 1_200_000 }, []).totalVnd).toBe(
      1_200_000,
    );
  });

  it('rejects totals above the booking limit', () => {
    expect(() =>
      computeBookingQuote({ priceVnd: MAX_BOOKING_TOTAL_VND }, [
        { id: 'a', name: 'x', priceVnd: 1 },
      ]),
    ).toThrow(BadRequestException);
  });
});
