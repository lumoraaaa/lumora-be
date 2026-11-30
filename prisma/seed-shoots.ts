import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { DEFAULT_CHECKLIST } from '../src/modules/workspace/checklist-template.js';

if (process.env.NODE_ENV === 'production')
  throw new Error('Shoot demo seed is for local development only.');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const storage = new S3Client({
  endpoint: process.env.STORAGE_S3_ENDPOINT ?? 'http://localhost:9000',
  region: process.env.STORAGE_S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.STORAGE_S3_ACCESS_KEY ?? 'lumora_local',
    secretAccessKey: process.env.STORAGE_S3_SECRET_KEY ?? 'lumora_local_secret',
  },
});
const bucket = process.env.STORAGE_S3_BUCKET ?? 'lumora-portfolio';
const samples = [
  {
    customerName: 'Demo · Lookbook Lam Linh',
    location: 'Quận 1, TP. Hồ Chí Minh',
    dayOffset: 0,
    status: 'ASSIGNED' as const,
    asset: null,
  },
  {
    customerName: 'Demo · Gia đình Minh Anh',
    location: 'Lumora Studio, TP. Hồ Chí Minh',
    dayOffset: 3,
    status: 'ASSIGNED' as const,
    asset: null,
  },
  {
    customerName: 'Demo · Chân dung Thảo Vy',
    location: 'Thảo Điền, TP. Hồ Chí Minh',
    dayOffset: -2,
    status: 'EDITING' as const,
    asset: 'ai-portrait-ivory.jpg',
  },
  {
    customerName: 'Demo · Kỷ niệm gia đình Hoàng',
    location: 'Lumora Studio, TP. Hồ Chí Minh',
    dayOffset: -5,
    status: 'DELIVERED' as const,
    asset: 'ai-family-warm.jpg',
  },
];

async function main() {
  const admin = await prisma.user.findFirst({
    where: { role: 'ADMIN', status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
  });
  const people = await prisma.photographerProfile.findMany({
    where: { user: { status: 'ACTIVE' } },
    orderBy: { createdAt: 'asc' },
  });
  if (!admin || !people.length)
    throw new Error(
      'Cần admin và ít nhất một nhiếp ảnh gia ACTIVE. Chạy db:seed và db:seed:portfolio với SEED_PORTFOLIO_PHOTOGRAPHER_PASSWORD trước.',
    );
  for (const person of people) {
    const exists = await prisma.photographerWeeklyHours.count({
      where: { photographerId: person.id },
    });
    if (!exists)
      await prisma.photographerWeeklyHours.createMany({
        data: Array.from({ length: 7 }, (_, weekday) => ({
          photographerId: person.id,
          weekday,
          startMinute: 8 * 60,
          endMinute: 19 * 60,
        })),
      });
  }
  let created = 0;
  for (const [index, sample] of samples.entries()) {
    const existing = await prisma.shootBooking.findFirst({
      where: { customerName: sample.customerName },
    });
    if (existing) continue;
    const start = new Date();
    start.setDate(start.getDate() + sample.dayOffset);
    start.setHours(9 + index, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 3600000);
    const booking = await prisma.shootBooking.create({
      data: {
        createdById: admin.id,
        photographerId: people[index % people.length].id,
        customerName: sample.customerName,
        customerEmail: `demo-shoot-${index + 1}@example.test`,
        location: sample.location,
        note: 'Buổi chụp mẫu để thử quy trình làm việc của nhiếp ảnh gia.',
        startAt: start,
        endAt: end,
        status: sample.status,
        brief:
          'Phong cách tự nhiên, tông ấm. Ưu tiên khoảnh khắc gia đình tương tác, tránh tạo dáng cứng.',
        deliveryDaysSnapshot: 7,
        deliveryDueAt: new Date(start.getTime() + 7 * 86400000),
        ...(sample.status === 'DELIVERED'
          ? { deliveredAt: new Date(start.getTime() + 3 * 86400000) }
          : {}),
        checklist: { create: DEFAULT_CHECKLIST },
        history: { create: { actorId: admin.id, toStatus: sample.status } },
      },
    });
    if (sample.asset) {
      const bytes = await readFile(
        new URL(`./seed-assets/${sample.asset}`, import.meta.url),
      );
      const key = `shoots/demo/${booking.id}/${sample.asset}`;
      await storage.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: bytes,
          ContentType: 'image/jpeg',
        }),
      );
      await prisma.shootPhoto.create({
        data: {
          bookingId: booking.id,
          uploaderUserId: admin.id,
          objectKey: key,
          originalName: sample.asset,
          contentType: 'image/jpeg',
          sizeBytes: bytes.length,
          kind: sample.status === 'DELIVERED' ? 'FINAL' : 'PREVIEW',
          status: 'READY',
          uploadExpiresAt: new Date(),
        },
      });
    }
    created++;
  }
  console.log(
    `Shoot demo seed: ${created} new bookings, ${people.length} active photographers with weekly hours.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    storage.destroy();
  });
