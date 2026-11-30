import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';

const DAY = 86_400_000;

/** Vietnam local midnight (UTC+7) for the day containing `date`. */
export function localDayStart(date: Date) {
  const local = new Date(date.getTime() + 7 * 3600000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - 7 * 3600000);
}

export function localMonthStart(date: Date) {
  const local = new Date(date.getTime() + 7 * 3600000);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 7 * 3600000,
  );
}

/**
 * Work statistics computed from real bookings. Rates are null when there is
 * nothing to measure yet so the UI can say so instead of showing 0%.
 */
export async function photographerStats(
  prisma: PrismaService,
  photographerId: string,
  now = new Date(),
) {
  const monthStart = localMonthStart(now);
  const windowStart = new Date(now.getTime() - 90 * DAY);
  const [completedTotal, completedThisMonth, shotsThisMonth, delivered] =
    await Promise.all([
      prisma.shootBooking.count({
        where: { photographerId, status: 'COMPLETED' },
      }),
      prisma.shootBooking.count({
        where: {
          photographerId,
          status: 'COMPLETED',
          updatedAt: { gte: monthStart },
        },
      }),
      prisma.shootBooking.count({
        where: {
          photographerId,
          startAt: { gte: monthStart, lt: now },
          status: {
            in: [
              'IN_PROGRESS',
              'SHOT',
              'PHOTO_SELECTION',
              'EDITING',
              'DELIVERED',
              'COMPLETED',
            ],
          },
        },
      }),
      prisma.shootBooking.findMany({
        where: {
          photographerId,
          deliveredAt: { gte: windowStart },
          status: { in: ['EDITING', 'DELIVERED', 'COMPLETED'] },
        },
        select: {
          startAt: true,
          deliveredAt: true,
          deliveryDueAt: true,
          photos: {
            where: { revisionRequestedAt: { not: null } },
            select: { id: true },
            take: 1,
          },
        },
      }),
    ]);
  const measured = delivered.filter((item) => item.deliveredAt);
  const withDue = measured.filter((item) => item.deliveryDueAt);
  const onTime = withDue.filter(
    (item) => item.deliveredAt! <= item.deliveryDueAt!,
  ).length;
  const turnaround = measured.map(
    (item) => (item.deliveredAt!.getTime() - item.startAt.getTime()) / DAY,
  );
  return {
    completedTotal,
    completedThisMonth,
    shotsThisMonth,
    deliveredLast90Days: measured.length,
    onTimeRate: withDue.length
      ? Math.round((onTime / withDue.length) * 100)
      : null,
    averageTurnaroundDays: turnaround.length
      ? Math.round(
          (turnaround.reduce((sum, value) => sum + value, 0) /
            turnaround.length) *
            10,
        ) / 10
      : null,
    revisionRate: measured.length
      ? Math.round(
          (measured.filter((item) => item.photos.length).length /
            measured.length) *
            100,
        )
      : null,
  };
}

/** Number of shoots a photographer already has on the local day of `at`. */
export async function shootsOnDay(
  prisma: { shootBooking: Prisma.TransactionClient['shootBooking'] },
  photographerId: string,
  at: Date,
  statuses: string[],
  excludeId?: string,
) {
  const start = localDayStart(at);
  return prisma.shootBooking.count({
    where: {
      photographerId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      startAt: { gte: start, lt: new Date(start.getTime() + DAY) },
      // Bookings waiting for payment hold their slot too, so the cap matches
      // public availability.
      OR: [
        { status: { in: statuses as never } },
        { status: 'PENDING_PAYMENT', holdExpiresAt: { gt: new Date() } },
      ],
    },
  });
}
