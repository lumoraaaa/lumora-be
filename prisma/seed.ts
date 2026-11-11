import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/modules/auth/password.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

async function main() {
  await prisma.studioSettings.upsert({
    where: { id: 'lumora' },
    create: {
      id: 'lumora',
      name: 'Lumora',
      tagline: 'Lưu giữ những khoảnh khắc đáng nhớ',
      introduction:
        'Dịch vụ chụp ảnh chân dung, gia đình và sự kiện tại Lumora.',
      serviceAreas: ['TP. Hồ Chí Minh'],
      openingHours: {
        monday: '09:00-18:00',
        tuesday: '09:00-18:00',
        wednesday: '09:00-18:00',
        thursday: '09:00-18:00',
        friday: '09:00-18:00',
        saturday: '09:00-18:00',
      },
      depositPolicy: 'Đặt cọc theo tỷ lệ hiển thị ở từng gói dịch vụ.',
    },
    update: {},
  });

  const categories = [
    { slug: 'chan-dung', name: 'Chân dung', sortOrder: 1 },
    { slug: 'gia-dinh', name: 'Gia đình', sortOrder: 2 },
    { slug: 'su-kien', name: 'Sự kiện', sortOrder: 3 },
  ];
  for (const category of categories) {
    await prisma.serviceCategory.upsert({
      where: { slug: category.slug },
      create: category,
      update: {},
    });
  }

  const portrait = await prisma.serviceCategory.findUniqueOrThrow({
    where: { slug: 'chan-dung' },
  });
  const family = await prisma.serviceCategory.findUniqueOrThrow({
    where: { slug: 'gia-dinh' },
  });
  const packages = [
    {
      categoryId: portrait.id,
      slug: 'chan-dung-co-ban',
      name: 'Chân dung cơ bản',
      summary: 'Buổi chụp cá nhân nhẹ nhàng tại studio.',
      priceVnd: 1200000,
      durationMinutes: 90,
      deliveredPhotoCount: 30,
      editedPhotoCount: 5,
      depositPercent: 30,
      styleTags: ['tối giản', 'chân dung'],
    },
    {
      categoryId: family.id,
      slug: 'gia-dinh-am-ap',
      name: 'Gia đình ấm áp',
      summary: 'Lưu giữ những khoảnh khắc của cả nhà.',
      priceVnd: 2500000,
      durationMinutes: 120,
      deliveredPhotoCount: 60,
      editedPhotoCount: 10,
      depositPercent: 30,
      styleTags: ['gia đình', 'tự nhiên'],
    },
  ];
  for (const item of packages) {
    await prisma.servicePackage.upsert({
      where: { slug: item.slug },
      create: { ...item, status: 'PUBLISHED' },
      update: {},
    });
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (adminEmail || adminPassword) {
    if (!adminEmail || !adminPassword || adminPassword.length < 12) {
      throw new Error(
        'Set both SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (at least 12 characters)',
      );
    }
    const existing = await prisma.user.findUnique({
      where: { email: adminEmail },
    });
    if (existing && existing.role !== 'ADMIN')
      throw new Error('Admin email belongs to another role');
    if (!existing) {
      await prisma.user.create({
        data: {
          email: adminEmail,
          name: 'Lumora Admin',
          role: 'ADMIN',
          passwordHash: await hashPassword(adminPassword),
        },
      });
    }
  }
  console.info('Seed completed');
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
