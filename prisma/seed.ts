import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/modules/auth/password.js';

const PAYMENT_POLICY =
  'Khi đặt lịch, bạn chọn thanh toán ngay toàn bộ bằng mã QR (lịch được giữ 30 phút) hoặc thanh toán toàn bộ sau buổi chụp. Lumora không thu tiền cọc.';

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
      tagline: 'Mỗi khoảnh khắc đều có một câu chuyện',
      introduction:
        'Những bức ảnh chân dung và gia đình được tạo nên từ ánh sáng, sự gần gũi và những khoảnh khắc rất riêng.',
      serviceAreas: ['TP. Hồ Chí Minh'],
      openingHours: {
        monday: '09:00-18:00',
        tuesday: '09:00-18:00',
        wednesday: '09:00-18:00',
        thursday: '09:00-18:00',
        friday: '09:00-18:00',
        saturday: '09:00-18:00',
      },
      paymentPolicy: PAYMENT_POLICY,
    },
    update: {},
  });
  // Studios seeded before payment options keep their old wording otherwise.
  await prisma.studioSettings.updateMany({
    where: {
      id: 'lumora',
      paymentPolicy: 'Thanh toán sau buổi chụp theo hướng dẫn trong lịch hẹn.',
    },
    data: { paymentPolicy: PAYMENT_POLICY },
  });
  await prisma.studioSettings.updateMany({
    where: {
      id: 'lumora',
      tagline: 'Lưu giữ những khoảnh khắc đáng nhớ',
    },
    data: { tagline: 'Mỗi khoảnh khắc đều có một câu chuyện' },
  });
  await prisma.studioSettings.updateMany({
    where: {
      id: 'lumora',
      introduction:
        'Dịch vụ chụp ảnh chân dung, gia đình và sự kiện tại Lumora.',
    },
    data: {
      introduction:
        'Những bức ảnh chân dung và gia đình được tạo nên từ ánh sáng, sự gần gũi và những khoảnh khắc rất riêng.',
    },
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
  const event = await prisma.serviceCategory.findUniqueOrThrow({
    where: { slug: 'su-kien' },
  });
  const demoAssetOrigin = (
    process.env.SEED_PUBLIC_ORIGIN ?? 'http://localhost:3100'
  ).replace(/\/$/, '');
  const packages = [
    {
      categoryId: portrait.id,
      slug: 'chan-dung-co-ban',
      name: 'Chân dung cơ bản',
      summary:
        'Một buổi chụp chân dung với ánh sáng dịu và nhịp chụp thoải mái.',
      priceVnd: 1200000,
      durationMinutes: 90,
      deliveredPhotoCount: 30,
      editedPhotoCount: 5,
      styleTags: ['tối giản', 'chân dung'],
      coverImageUrl: `${demoAssetOrigin}/demo/ai-portrait-ivory.jpg`,
    },
    {
      categoryId: family.id,
      slug: 'gia-dinh-am-ap',
      name: 'Gia đình ấm áp',
      summary: 'Những cái ôm, ánh nhìn và tiếng cười của cả nhà.',
      priceVnd: 2500000,
      durationMinutes: 120,
      deliveredPhotoCount: 60,
      editedPhotoCount: 10,
      styleTags: ['gia đình', 'tự nhiên'],
      coverImageUrl: `${demoAssetOrigin}/demo/ai-family-warm.jpg`,
    },
    {
      categoryId: portrait.id,
      slug: 'chan-dung-thuong-hieu',
      name: 'Chân dung thương hiệu',
      summary: 'Chân dung chỉn chu cho hồ sơ và hình ảnh cá nhân.',
      priceVnd: 2200000,
      durationMinutes: 120,
      deliveredPhotoCount: 50,
      editedPhotoCount: 10,
      styleTags: ['thương hiệu', 'profile'],
      coverImageUrl: `${demoAssetOrigin}/demo/ai-brand-founder.jpg`,
    },
    {
      categoryId: portrait.id,
      slug: 'chan-dung-concept',
      name: 'Chân dung concept',
      summary: 'Bộ ảnh theo ý tưởng riêng, chú trọng ánh sáng và biểu cảm.',
      priceVnd: 3800000,
      durationMinutes: 150,
      deliveredPhotoCount: 80,
      editedPhotoCount: 20,
      styleTags: ['concept', 'editorial'],
      coverImageUrl: `${demoAssetOrigin}/demo/web-portrait-monochrome.jpg`,
    },
    {
      categoryId: family.id,
      slug: 'gia-dinh-khoanh-khac',
      name: 'Khoảnh khắc gia đình',
      summary: 'Dành cho những buổi sum họp nhiều thế hệ.',
      priceVnd: 3500000,
      durationMinutes: 150,
      deliveredPhotoCount: 90,
      editedPhotoCount: 15,
      styleTags: ['gia đình', 'nhiều thế hệ'],
      coverImageUrl: `${demoAssetOrigin}/demo/web-family-five.jpg`,
    },
    {
      categoryId: family.id,
      slug: 'me-bau-diu-dang',
      name: 'Mẹ bầu dịu dàng',
      summary: 'Một dấu mốc dịu dàng trước ngày đón thành viên mới.',
      priceVnd: 2900000,
      durationMinutes: 120,
      deliveredPhotoCount: 60,
      editedPhotoCount: 12,
      styleTags: ['mẹ bầu', 'studio'],
      coverImageUrl: `${demoAssetOrigin}/demo/ai-maternity-ivory.jpg`,
    },
    {
      categoryId: event.id,
      slug: 'su-kien-than-mat',
      name: 'Sự kiện thân mật',
      summary: 'Ghi lại nhịp điệu và cảm xúc của ngày gặp gỡ.',
      priceVnd: 4900000,
      durationMinutes: 240,
      deliveredPhotoCount: 180,
      editedPhotoCount: 30,
      styleTags: ['sự kiện', 'phóng sự'],
      coverImageUrl: `${demoAssetOrigin}/demo/ai-wedding-reception.jpg`,
    },
    {
      categoryId: event.id,
      slug: 'su-kien-thuong-hieu',
      name: 'Sự kiện thương hiệu',
      summary: 'Những khoảnh khắc làm nên câu chuyện của thương hiệu.',
      priceVnd: 6500000,
      durationMinutes: 360,
      deliveredPhotoCount: 250,
      editedPhotoCount: 40,
      styleTags: ['sự kiện', 'doanh nghiệp'],
      coverImageUrl: `${demoAssetOrigin}/demo/ai-studio-bts.jpg`,
    },
  ];
  const previousSummaries: Record<string, string> = {
    'chan-dung-co-ban': 'Buổi chụp cá nhân nhẹ nhàng tại studio.',
    'gia-dinh-am-ap': 'Lưu giữ những khoảnh khắc của cả nhà.',
    'chan-dung-thuong-hieu':
      'Hình ảnh chuyên nghiệp dành cho hồ sơ và truyền thông cá nhân.',
    'chan-dung-concept':
      'Một concept riêng với ánh sáng và cách thể hiện có chủ đích.',
    'gia-dinh-khoanh-khac':
      'Bộ ảnh nhiều thế hệ trong không gian studio ấm cúng.',
    'me-bau-diu-dang':
      'Lưu giữ cột mốc chờ đón thành viên mới bằng ánh sáng mềm.',
    'su-kien-than-mat':
      'Phóng sự hình ảnh cho tiệc cưới và những dịp đặc biệt.',
    'su-kien-thuong-hieu':
      'Ghi lại hoạt động, con người và những khoảnh khắc nổi bật.',
  };
  for (const item of packages) {
    await prisma.servicePackage.upsert({
      where: { slug: item.slug },
      create: { ...item, status: 'PUBLISHED' },
      update: {},
    });
    await prisma.servicePackage.updateMany({
      where: { slug: item.slug, summary: previousSummaries[item.slug] },
      data: { summary: item.summary },
    });
    await prisma.servicePackage.updateMany({
      where: { slug: item.slug, coverImageUrl: null },
      data: { coverImageUrl: item.coverImageUrl },
    });
  }

  const sampleAddOns = [
    {
      packageSlug: 'chan-dung-co-ban',
      name: 'In ảnh 20×30',
      description: 'Một bản in chất lượng cao.',
      priceVnd: 180000,
    },
    {
      packageSlug: 'chan-dung-co-ban',
      name: 'Giao ảnh nhanh',
      description: 'Ưu tiên bàn giao ảnh thành phẩm.',
      priceVnd: 350000,
    },
    {
      packageSlug: 'gia-dinh-am-ap',
      name: 'Album mini',
      description: 'Album in lưu giữ những khoảnh khắc của gia đình.',
      priceVnd: 450000,
    },
    {
      packageSlug: 'su-kien-than-mat',
      name: 'Bộ ảnh in chọn lọc',
      description: 'Tuyển chọn và in những khung hình đáng nhớ.',
      priceVnd: 650000,
    },
  ];
  for (const addOn of sampleAddOns) {
    const servicePackage = await prisma.servicePackage.findUniqueOrThrow({
      where: { slug: addOn.packageSlug },
      select: { id: true },
    });
    const existing = await prisma.serviceAddOn.findFirst({
      where: { packageId: servicePackage.id, name: addOn.name },
      select: { id: true },
    });
    if (!existing)
      await prisma.serviceAddOn.create({
        data: {
          packageId: servicePackage.id,
          name: addOn.name,
          description: addOn.description,
          priceVnd: addOn.priceVnd,
        },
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
