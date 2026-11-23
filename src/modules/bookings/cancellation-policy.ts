import { BadRequestException } from '@nestjs/common';

/**
 * A cancellation tier: cancelling at least `minHoursBefore` hours before the
 * shoot keeps `refundPercent`% of the deposit refundable. The rest of the
 * deposit is the cancellation fee. Money paid beyond the deposit is always
 * refunded in full when a booking is cancelled.
 */
export type CancellationTier = {
  minHoursBefore: number;
  refundPercent: number;
};

export const DEFAULT_CANCELLATION_TIERS: CancellationTier[] = [
  { minHoursBefore: 72, refundPercent: 100 },
  { minHoursBefore: 24, refundPercent: 50 },
  { minHoursBefore: 0, refundPercent: 0 },
];

const MAX_TIERS = 6;
const MAX_HOURS = 24 * 60;

export function normalizeTiers(input: unknown): CancellationTier[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_TIERS)
    throw new BadRequestException(
      `Chính sách hủy cần từ 1 đến ${MAX_TIERS} mốc.`,
    );
  const tiers = input.map((item) => {
    const tier = item as Partial<CancellationTier>;
    if (
      !Number.isInteger(tier.minHoursBefore) ||
      !Number.isInteger(tier.refundPercent) ||
      tier.minHoursBefore! < 0 ||
      tier.minHoursBefore! > MAX_HOURS ||
      tier.refundPercent! < 0 ||
      tier.refundPercent! > 100
    )
      throw new BadRequestException(
        'Mỗi mốc hủy cần số giờ 0–1440 và tỷ lệ hoàn 0–100%.',
      );
    return {
      minHoursBefore: tier.minHoursBefore!,
      refundPercent: tier.refundPercent!,
    };
  });
  tiers.sort((a, b) => b.minHoursBefore - a.minHoursBefore);
  for (let index = 1; index < tiers.length; index += 1) {
    if (tiers[index].minHoursBefore === tiers[index - 1].minHoursBefore)
      throw new BadRequestException('Các mốc giờ hủy không được trùng nhau.');
    if (tiers[index].refundPercent > tiers[index - 1].refundPercent)
      throw new BadRequestException(
        'Hủy càng sát giờ chụp thì tỷ lệ hoàn không được cao hơn.',
      );
  }
  return tiers;
}

/** Reads stored tiers; falls back to the default policy if absent/invalid. */
export function readTiers(...candidates: unknown[]): CancellationTier[] {
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined) continue;
    try {
      return normalizeTiers(candidate);
    } catch {
      continue;
    }
  }
  return DEFAULT_CANCELLATION_TIERS;
}

export function describeTiers(tiers: CancellationTier[]) {
  return tiers.map((tier, index) => {
    const upper = index > 0 ? tiers[index - 1].minHoursBefore : null;
    const when =
      upper === null
        ? `Hủy trước từ ${tier.minHoursBefore} giờ trở lên`
        : tier.minHoursBefore === 0
          ? `Hủy trong vòng ${upper} giờ trước buổi chụp`
          : `Hủy trước ${tier.minHoursBefore}–${upper} giờ`;
    return `${when}: hoàn ${tier.refundPercent}% tiền cọc`;
  });
}

export type CancellationQuote = {
  initiator: 'CUSTOMER' | 'STUDIO';
  hoursBefore: number;
  tier: CancellationTier | null;
  refundPercent: number;
  depositVnd: number;
  paidVnd: number;
  feeVnd: number;
  refundVnd: number;
};

/**
 * Pure calculation used by both the quote endpoint and the cancel command so
 * the customer sees exactly what will be applied.
 * - `paidVnd`: money actually received and not yet refunded/being refunded.
 * - The fee is taken only from the deposit portion of `paidVnd`.
 */
export function quoteCancellation(input: {
  initiator: 'CUSTOMER' | 'STUDIO';
  startAt: Date;
  now: Date;
  depositVnd: number;
  paidVnd: number;
  tiers: CancellationTier[];
}): CancellationQuote {
  const hoursBefore =
    (input.startAt.getTime() - input.now.getTime()) / 3_600_000;
  const paidVnd = Math.max(0, input.paidVnd);
  const tier =
    input.initiator === 'STUDIO'
      ? null
      : (input.tiers.find((item) => hoursBefore >= item.minHoursBefore) ??
        null);
  const refundPercent =
    input.initiator === 'STUDIO' ? 100 : (tier?.refundPercent ?? 0);
  const feeBase = Math.min(Math.max(0, input.depositVnd), paidVnd);
  const feeVnd = Math.round((feeBase * (100 - refundPercent)) / 100);
  return {
    initiator: input.initiator,
    hoursBefore: Math.round(hoursBefore * 10) / 10,
    tier,
    refundPercent,
    depositVnd: input.depositVnd,
    paidVnd,
    feeVnd,
    refundVnd: paidVnd - feeVnd,
  };
}
