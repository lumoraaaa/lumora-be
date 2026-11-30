import { BadRequestException } from '@nestjs/common';

/** Upper bound for one booking, shared by every booking entry point. */
export const MAX_BOOKING_TOTAL_VND = 2_000_000_000;

export type BookingQuote = {
  basePriceVnd: number;
  addOns: { id: string; name: string; priceVnd: number }[];
  totalVnd: number;
};

/**
 * The single price rule for a customer booking: package price plus the price
 * of each selected add-on, as stored in the catalog right now. Booking
 * creation and the assistant's price quotes both call this function.
 */
export function computeBookingQuote(
  servicePackage: { priceVnd: number },
  addOns: { id: string; name: string; priceVnd: number }[],
): BookingQuote {
  const totalVnd =
    servicePackage.priceVnd +
    addOns.reduce((sum, addOn) => sum + addOn.priceVnd, 0);
  if (totalVnd > MAX_BOOKING_TOTAL_VND)
    throw new BadRequestException('Tổng giá trị đơn vượt giới hạn.');
  return {
    basePriceVnd: servicePackage.priceVnd,
    addOns: addOns.map(({ id, name, priceVnd }) => ({ id, name, priceVnd })),
    totalVnd,
  };
}
