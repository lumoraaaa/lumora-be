import { randomUUID } from 'node:crypto';
import { DashboardService } from '../src/modules/dashboard/dashboard.service.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';

describe('Admin dashboard accounting (e2e)', () => {
  const prisma = new PrismaService();
  const dashboard = new DashboardService(prisma);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('counts each receipt once, subtracts completed refunds and excludes review-only money', async () => {
    const suffix = randomUUID().slice(0, 8);
    const users: string[] = [];
    const bookings: string[] = [];
    const payments: string[] = [];
    let profileId = '';
    let categoryId = '';
    let packageId = '';
    try {
      const before = await dashboard.get('30d');
      const passwordHash = await hashPassword(`DashboardFixture-${suffix}`);
      const [admin, customer, photographer] = await Promise.all(
        (['ADMIN', 'CUSTOMER', 'PHOTOGRAPHER'] as const).map((role) =>
          prisma.user.create({
            data: {
              email: `dashboard-${role.toLowerCase()}-${suffix}@example.test`,
              name: `Dashboard ${role}`,
              role,
              passwordHash,
            },
          }),
        ),
      );
      users.push(admin.id, customer.id, photographer.id);
      const profile = await prisma.photographerProfile.create({
        data: { userId: photographer.id, displayName: `Dashboard ${suffix}` },
      });
      profileId = profile.id;
      const category = await prisma.serviceCategory.create({
        data: { name: `Dashboard ${suffix}`, slug: `dashboard-${suffix}` },
      });
      categoryId = category.id;
      const servicePackage = await prisma.servicePackage.create({
        data: {
          categoryId,
          name: `Dashboard package ${suffix}`,
          slug: `dashboard-package-${suffix}`,
          priceVnd: 2_000_000,
          durationMinutes: 60,
          deliveredPhotoCount: 10,
          editedPhotoCount: 3,
          depositPercent: 25,
        },
      });
      packageId = servicePackage.id;
      const createBooking = async (
        status: 'SHOT' | 'CONFIRMED' | 'CANCELLED',
        price: number,
        offsetDays: number,
      ) => {
        const startAt = new Date(Date.now() + offsetDays * 86_400_000);
        const booking = await prisma.shootBooking.create({
          data: {
            code: `DASH-${randomUUID().slice(0, 8)}`,
            customerId: customer.id,
            photographerId: profile.id,
            packageId,
            createdById: admin.id,
            customerName: customer.name,
            location: 'Studio',
            packageNameSnapshot: servicePackage.name,
            priceSnapshotVnd: price,
            startAt,
            endAt: new Date(startAt.getTime() + 3_600_000),
            status,
          },
        });
        bookings.push(booking.id);
        return booking;
      };
      const shot = await createBooking('SHOT', 2_000_000, -1);
      await createBooking('CONFIRMED', 1_000_000, 1);
      const cancelled = await createBooking('CANCELLED', 1_200_000, 2);
      const createPayment = async (
        bookingId: string,
        kind: 'DEPOSIT' | 'FINAL',
        receivedVnd: number,
        status: 'SUCCEEDED' | 'REFUNDED' | 'LATE_PAID',
        outcome: 'SUCCEEDED' | 'LATE_PAID',
      ) => {
        const payment = await prisma.payment.create({
          data: {
            bookingId,
            kind,
            method: 'CASH',
            status,
            amountVnd: receivedVnd,
            receivedVnd,
            transactions: {
              create: {
                providerEventId: `DASH:${randomUUID()}`,
                amountVnd: receivedVnd,
                outcome,
              },
            },
          },
        });
        payments.push(payment.id);
        return payment;
      };
      await createPayment(
        shot.id,
        'DEPOSIT',
        500_000,
        'SUCCEEDED',
        'SUCCEEDED',
      );
      await createPayment(
        shot.id,
        'FINAL',
        1_000_000,
        'SUCCEEDED',
        'SUCCEEDED',
      );
      const cancelledDeposit = await createPayment(
        cancelled.id,
        'DEPOSIT',
        400_000,
        'REFUNDED',
        'SUCCEEDED',
      );
      await prisma.refund.create({
        data: {
          paymentId: cancelledDeposit.id,
          amountVnd: 200_000,
          method: 'CASH',
          status: 'COMPLETED',
          reason: 'Dashboard fixture',
          completedAt: new Date(),
        },
      });
      const late = await createPayment(
        cancelled.id,
        'FINAL',
        100_000,
        'LATE_PAID',
        'LATE_PAID',
      );
      await prisma.refund.create({
        data: {
          paymentId: late.id,
          amountVnd: 100_000,
          method: 'CASH',
          status: 'COMPLETED',
          reason: 'Late payment fixture',
          completedAt: new Date(),
        },
      });

      const after = await dashboard.get('30d');
      expect(after.kpis.revenueVnd - before.kpis.revenueVnd).toBe(1_700_000);
      expect(after.kpis.grossReceiptsVnd - before.kpis.grossReceiptsVnd).toBe(
        1_900_000,
      );
      expect(after.kpis.depositsVnd - before.kpis.depositsVnd).toBe(900_000);
      expect(after.kpis.finalPaymentsVnd - before.kpis.finalPaymentsVnd).toBe(
        1_000_000,
      );
      expect(after.kpis.refundsVnd - before.kpis.refundsVnd).toBe(200_000);
      expect(after.kpis.receivablesVnd - before.kpis.receivablesVnd).toBe(
        500_000,
      );
      expect(after.kpis.bookings - before.kpis.bookings).toBe(3);
      expect(after.kpis.newCustomers - before.kpis.newCustomers).toBe(1);
      expect(
        after.services.categories.find((row) => row.id === categoryId)
          ?.revenueVnd,
      ).toBe(1_700_000);
      expect(
        after.customers.top.find((row) => row.id === customer.id)?.netPaidVnd,
      ).toBe(1_700_000);
      expect(
        after.trend.reduce((sum, row) => sum + row.revenueVnd, 0) -
          before.trend.reduce((sum, row) => sum + row.revenueVnd, 0),
      ).toBe(1_700_000);
    } finally {
      if (payments.length) {
        await prisma.refund.deleteMany({
          where: { paymentId: { in: payments } },
        });
        await prisma.paymentTransaction.deleteMany({
          where: { paymentId: { in: payments } },
        });
        await prisma.payment.deleteMany({ where: { id: { in: payments } } });
      }
      if (bookings.length)
        await prisma.shootBooking.deleteMany({
          where: { id: { in: bookings } },
        });
      if (packageId)
        await prisma.servicePackage.delete({ where: { id: packageId } });
      if (categoryId)
        await prisma.serviceCategory.delete({ where: { id: categoryId } });
      if (profileId)
        await prisma.photographerProfile.delete({ where: { id: profileId } });
      if (users.length)
        await prisma.user.deleteMany({ where: { id: { in: users } } });
    }
  });
});
