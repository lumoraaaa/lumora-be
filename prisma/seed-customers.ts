import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/modules/auth/password.js';

if (process.env.NODE_ENV === 'production')
  throw new Error('Customer demo seed is for local development only.');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const DAY = 86_400_000;
// Demo accounts get a random password nobody knows (use "Quên mật khẩu" to
// sign in); they exist so the CRM screens have real history to show.
const customers = [
  {
    name: 'Demo · Lê Thu Hà',
    phone: '0903 112 233',
    tags: ['VIP', 'Gia đình'],
    joinedDaysAgo: 400,
    bookings: [
      { daysFromNow: -300, status: 'COMPLETED' as const, price: 3_500_000 },
      { daysFromNow: -120, status: 'COMPLETED' as const, price: 4_200_000 },
      { daysFromNow: 9, status: 'CONFIRMED' as const, price: 4_200_000 },
    ],
  },
  {
    name: 'Demo · Phạm Quốc Bảo',
    phone: '0918 445 566',
    tags: ['Doanh nghiệp'],
    joinedDaysAgo: 210,
    bookings: [
      { daysFromNow: -190, status: 'COMPLETED' as const, price: 8_000_000 },
    ],
  },
  {
    name: 'Demo · Võ Ngọc Trâm',
    phone: null,
    tags: [],
    joinedDaysAgo: 12,
    bookings: [
      {
        daysFromNow: 4,
        status: 'CONFIRMED' as const,
        price: 2_500_000,
        prepaid: true,
      },
    ],
  },
  {
    name: 'Demo · Đặng Minh Khoa',
    phone: '0987 000 111',
    tags: ['Cưới'],
    joinedDaysAgo: 60,
    bookings: [
      { daysFromNow: -40, status: 'CANCELLED' as const, price: 6_000_000 },
    ],
  },
  {
    name: 'Demo · Hoàng Yến Nhi',
    phone: null,
    tags: [],
    joinedDaysAgo: 3,
    bookings: [],
  },
];

async function main() {
  const photographer = await prisma.photographerProfile.findFirst({
    where: { user: { status: 'ACTIVE' } },
    orderBy: { createdAt: 'asc' },
  });
  if (!photographer)
    throw new Error(
      'Cần ít nhất một nhiếp ảnh gia ACTIVE (chạy db:seed:portfolio).',
    );
  let created = 0;
  for (const [index, sample] of customers.entries()) {
    const email = `demo-customer-${index + 1}@example.local`;
    if (await prisma.user.findUnique({ where: { email } })) continue;
    const user = await prisma.user.create({
      data: {
        email,
        name: sample.name,
        phone: sample.phone,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        passwordHash: await hashPassword(randomBytes(24).toString('base64url')),
        customerTags: sample.tags,
        createdAt: new Date(Date.now() - sample.joinedDaysAgo * DAY),
      },
    });
    for (const [n, item] of sample.bookings.entries()) {
      const startAt = new Date(Date.now() + item.daysFromNow * DAY);
      startAt.setUTCHours(2, 0, 0, 0);
      // Prepaid (PAY_NOW) bookings are paid in full when booked; the others
      // pay after the shoot. Cancelled demo bookings were prepaid.
      const prepaid =
        ('prepaid' in item && item.prepaid) || item.status === 'CANCELLED';
      const paid = prepaid || item.status === 'COMPLETED' ? item.price : 0;
      const booking = await prisma.shootBooking.create({
        data: {
          code: `LM-DEMO${index + 1}${n + 1}`,
          customerId: user.id,
          createdById: user.id,
          photographerId: photographer.id,
          customerName: sample.name,
          customerEmail: email,
          location: 'Lumora Studio, TP. Hồ Chí Minh',
          startAt,
          endAt: new Date(startAt.getTime() + 2 * 3_600_000),
          status: item.status,
          packageNameSnapshot: 'Gói demo',
          priceSnapshotVnd: item.price,
          paymentOption: prepaid ? 'PAY_NOW' : 'PAY_LATER',
          deliveryDaysSnapshot: 7,
          deliveryDueAt: new Date(startAt.getTime() + 7 * DAY),
          ...(item.status === 'CANCELLED'
            ? { cancelledAt: new Date(startAt.getTime() - 10 * DAY) }
            : {}),
          history: { create: { toStatus: item.status } },
        },
      });
      if (paid)
        await prisma.payment.create({
          data: {
            bookingId: booking.id,
            kind: prepaid ? 'PREPAY' : 'FINAL',
            method: 'CASH',
            status: item.status === 'CANCELLED' ? 'REFUNDED' : 'SUCCEEDED',
            amountVnd: paid,
            receivedVnd: paid,
            ...(item.status === 'CANCELLED'
              ? {
                  refunds: {
                    create: {
                      amountVnd: Math.round(paid / 2),
                      method: 'CASH',
                      reason: 'Hoàn 50% theo chính sách hủy (demo).',
                      completedAt: new Date(),
                    },
                  },
                }
              : {}),
          },
        });
    }
    created++;
  }
  console.log(`Customer demo seed: ${created} new customers.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
