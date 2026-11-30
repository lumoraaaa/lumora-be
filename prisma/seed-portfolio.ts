import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { hashPassword } from '../src/modules/auth/password.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Portfolio demo seed is for local development only.');
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const bucket = process.env.STORAGE_S3_BUCKET ?? 'lumora-portfolio';
const storage = new S3Client({
  endpoint: process.env.STORAGE_S3_ENDPOINT ?? 'http://localhost:9000',
  region: process.env.STORAGE_S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.STORAGE_S3_ACCESS_KEY ?? 'lumora_local',
    secretAccessKey: process.env.STORAGE_S3_SECRET_KEY ?? 'lumora_local_secret',
  },
});

const assets = {
  'ai-portrait-ivory.jpg': { width: 1350, height: 1800 },
  'ai-family-warm.jpg': { width: 1440, height: 1800 },
  'ai-couple-golden.jpg': { width: 1440, height: 1800 },
  'ai-maternity-ivory.jpg': { width: 1440, height: 1800 },
  'ai-brand-founder.jpg': { width: 1440, height: 1800 },
  'ai-wedding-reception.jpg': { width: 1800, height: 1200 },
  'ai-child-play.jpg': { width: 1440, height: 1800 },
  'ai-studio-bts.jpg': { width: 1800, height: 1200 },
  'web-portrait-monochrome.jpg': { width: 1600, height: 2400 },
  'web-family-five.jpg': { width: 1600, height: 2000 },
  'web-family-playful.jpg': { width: 1600, height: 1067 },
  'web-couple-park.jpg': { width: 1600, height: 2400 },
  'web-studio-review.jpg': { width: 1600, height: 900 },
  'web-studio-shoot.jpg': { width: 1600, height: 900 },
  'editorial.jpg': { width: 1024, height: 1536 },
  'family.jpg': { width: 1024, height: 1536 },
  'couple.jpg': { width: 1025, height: 1535 },
  'studio.jpg': { width: 1672, height: 941 },
  'corporate.jpg': { width: 1536, height: 1024 },
  'hero.jpg': { width: 1672, height: 941 },
} as const;
type AssetName = keyof typeof assets;

const photographers = [
  {
    email: 'portfolio.mai-an@lumora.local',
    name: 'Mai An',
    displayName: 'Mai An',
    bio: 'Nhiếp ảnh gia yêu ánh sáng tự nhiên và những khoảnh khắc đời thường.',
    styles: ['chân dung', 'đời thường'],
    experienceYears: 0,
  },
  {
    email: 'portfolio.minh-khoa@lumora.local',
    name: 'Minh Khoa',
    displayName: 'Minh Khoa',
    bio: 'Tập trung vào câu chuyện của con người và không gian.',
    styles: ['sự kiện', 'phóng sự'],
    experienceYears: 0,
  },
  {
    email: 'portfolio.lan-chi@lumora.local',
    name: 'Lan Chi',
    displayName: 'Lan Chi',
    bio: 'Ghi lại sự gắn bó của gia đình, trẻ nhỏ và những cột mốc đầu đời.',
    styles: ['gia đình', 'mẹ bầu', 'trẻ em'],
    experienceYears: 0,
  },
] as const;

type SeedPortfolio = {
  slug: string;
  title: string;
  description: string;
  status: 'DRAFT' | 'APPROVED' | 'HIDDEN';
  sortOrder: number;
  photographerEmail?: string;
  photos: { asset: AssetName; alt: string }[];
};

const portfolios: SeedPortfolio[] = [
  {
    slug: 'demo-chan-dung-tinh-gian',
    title: 'Chân dung tinh giản',
    description:
      'Một khoảng lặng trong studio, nơi ánh sáng và cảm xúc tạo nên những khung hình chân thật.',
    status: 'APPROVED',
    sortOrder: 1,
    photos: [
      { asset: 'editorial.jpg', alt: 'Chân dung trong ánh sáng mềm' },
      { asset: 'studio.jpg', alt: 'Không gian studio Lumora' },
    ],
  },
  {
    slug: 'demo-gia-dinh-ben-nhau',
    title: 'Gia đình bên nhau',
    description:
      'Những cử chỉ gần gũi và niềm vui giản dị của một buổi chụp gia đình.',
    status: 'APPROVED',
    sortOrder: 2,
    photos: [
      { asset: 'family.jpg', alt: 'Khoảnh khắc gia đình ấm áp' },
      { asset: 'couple.jpg', alt: 'Hai người trong khoảnh khắc tự nhiên' },
    ],
  },
  {
    slug: 'demo-mai-an-anh-sang-tu-nhien',
    title: 'Ánh sáng tự nhiên',
    description:
      'Bộ ảnh chân dung và tình cảm theo góc nhìn nhẹ nhàng của nhiếp ảnh gia Mai An.',
    status: 'APPROVED',
    sortOrder: 3,
    photographerEmail: photographers[0].email,
    photos: [
      { asset: 'couple.jpg', alt: 'Cặp đôi trong ánh sáng tự nhiên' },
      { asset: 'editorial.jpg', alt: 'Chân dung tối giản' },
    ],
  },
  {
    slug: 'demo-minh-khoa-hau-truong',
    title: 'Một ngày hậu trường',
    description: 'Bộ ảnh phóng sự đang được chuẩn bị để gửi duyệt.',
    status: 'DRAFT',
    sortOrder: 4,
    photographerEmail: photographers[1].email,
    photos: [
      { asset: 'corporate.jpg', alt: 'Khoảnh khắc làm việc tại studio' },
    ],
  },
  {
    slug: 'demo-lumora-luu-tru',
    title: 'Khoảnh khắc lưu trữ',
    description: 'Bộ ảnh đã được ẩn khỏi trang public để kiểm tra phân quyền.',
    status: 'HIDDEN',
    sortOrder: 5,
    photos: [{ asset: 'hero.jpg', alt: 'Không gian chụp ảnh Lumora' }],
  },
  {
    slug: 'demo-chan-dung-anh-sang-mem',
    title: 'Chân dung trong ánh sáng mềm',
    description: 'Chất liệu nền ấm và ánh sáng dịu tôn lên biểu cảm tự nhiên.',
    status: 'APPROVED',
    sortOrder: 6,
    photographerEmail: photographers[0].email,
    photos: [
      { asset: 'ai-portrait-ivory.jpg', alt: 'Chân dung áo kem trong studio' },
      {
        asset: 'web-portrait-monochrome.jpg',
        alt: 'Chân dung studio đen trắng',
      },
      { asset: 'editorial.jpg', alt: 'Chân dung editorial trong studio' },
    ],
  },
  {
    slug: 'demo-gia-dinh-ngay-cuoi-tuan',
    title: 'Một ngày cuối tuần bên nhau',
    description:
      'Câu chuyện gia đình được giữ lại bằng những khung hình gần gũi.',
    status: 'APPROVED',
    sortOrder: 7,
    photographerEmail: photographers[2].email,
    photos: [
      { asset: 'ai-family-warm.jpg', alt: 'Gia đình bốn người trong studio' },
      {
        asset: 'web-family-five.jpg',
        alt: 'Gia đình năm người chụp ảnh studio',
      },
      { asset: 'web-family-playful.jpg', alt: 'Gia đình nhỏ trong studio' },
    ],
  },
  {
    slug: 'demo-chuyen-tinh-mua-nang',
    title: 'Chuyện tình mùa nắng',
    description: 'Buổi chụp ngoại cảnh nhẹ nhàng của hai người.',
    status: 'APPROVED',
    sortOrder: 8,
    photographerEmail: photographers[0].email,
    photos: [
      { asset: 'ai-couple-golden.jpg', alt: 'Cặp đôi dưới nắng chiều' },
      { asset: 'web-couple-park.jpg', alt: 'Cặp đôi trong công viên' },
      { asset: 'couple.jpg', alt: 'Khoảnh khắc cặp đôi ngoài trời' },
    ],
  },
  {
    slug: 'demo-cham-vao-mua-moi',
    title: 'Chạm vào mùa mới',
    description:
      'Một bộ ảnh mẹ bầu tối giản, tập trung vào ánh sáng và cảm xúc.',
    status: 'APPROVED',
    sortOrder: 9,
    photographerEmail: photographers[2].email,
    photos: [
      { asset: 'ai-maternity-ivory.jpg', alt: 'Mẹ bầu bên rèm cửa sáng' },
      { asset: 'ai-portrait-ivory.jpg', alt: 'Chân dung studio ánh sáng ấm' },
    ],
  },
  {
    slug: 'demo-nguoi-dung-sau-thuong-hieu',
    title: 'Người đứng sau thương hiệu',
    description: 'Chân dung nghề nghiệp mang vẻ tự tin và gần gũi.',
    status: 'APPROVED',
    sortOrder: 10,
    photographerEmail: photographers[1].email,
    photos: [
      { asset: 'ai-brand-founder.jpg', alt: 'Chân dung nữ doanh nhân' },
      { asset: 'corporate.jpg', alt: 'Không gian làm việc chuyên nghiệp' },
      {
        asset: 'web-studio-shoot.jpg',
        alt: 'Hậu trường buổi chụp thương hiệu',
      },
    ],
  },
  {
    slug: 'demo-nhung-chiec-may-bay-giay',
    title: 'Những chiếc máy bay giấy',
    description: 'Niềm vui của trẻ nhỏ trong một buổi chụp tự nhiên.',
    status: 'APPROVED',
    sortOrder: 11,
    photographerEmail: photographers[2].email,
    photos: [
      {
        asset: 'ai-child-play.jpg',
        alt: 'Em bé chơi máy bay giấy trong studio',
      },
      { asset: 'ai-family-warm.jpg', alt: 'Gia đình vui đùa cùng nhau' },
    ],
  },
  {
    slug: 'demo-ngay-vui-tron-ven',
    title: 'Ngày vui trọn vẹn',
    description: 'Những cuộc gặp gỡ và lời chúc trong một buổi tiệc thân mật.',
    status: 'APPROVED',
    sortOrder: 12,
    photographerEmail: photographers[1].email,
    photos: [
      {
        asset: 'ai-wedding-reception.jpg',
        alt: 'Cặp đôi chào khách trong tiệc cưới',
      },
      { asset: 'web-couple-park.jpg', alt: 'Cặp đôi chụp ngoại cảnh' },
    ],
  },
  {
    slug: 'demo-phia-sau-khung-hinh',
    title: 'Phía sau khung hình',
    description:
      'Một ngày làm việc trong studio với ánh sáng, máy ảnh và ekip.',
    status: 'APPROVED',
    sortOrder: 13,
    photographerEmail: photographers[1].email,
    photos: [
      { asset: 'ai-studio-bts.jpg', alt: 'Ekip chuẩn bị ánh sáng studio' },
      {
        asset: 'web-studio-review.jpg',
        alt: 'Nhiếp ảnh gia cùng người mẫu xem ảnh',
      },
      { asset: 'web-studio-shoot.jpg', alt: 'Buổi chụp trong studio' },
    ],
  },
];

async function ensureBucket() {
  try {
    await storage.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await storage.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

async function ensurePhotographer(
  data: (typeof photographers)[number],
  passwordHash?: string,
) {
  let user = await prisma.user.findUnique({ where: { email: data.email } });
  if (user && user.role !== 'PHOTOGRAPHER') {
    throw new Error(`${data.email} belongs to another role`);
  }
  if (!user) {
    user = await prisma.user.create({
      data: {
        email: data.email,
        name: data.name,
        role: 'PHOTOGRAPHER',
        status: passwordHash ? 'ACTIVE' : 'INVITED',
        passwordHash,
      },
    });
  } else if (passwordHash && !user.passwordHash) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, status: 'ACTIVE' },
    });
  }
  const profile = await prisma.photographerProfile.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      displayName: data.displayName,
      bio: data.bio,
      styles: [...data.styles],
      experienceYears: data.experienceYears,
    },
    update: {},
  });
  return { userId: user.id, profileId: profile.id };
}

async function main() {
  const password = process.env.SEED_PORTFOLIO_PHOTOGRAPHER_PASSWORD;
  if (password && password.length < 12) {
    throw new Error(
      'SEED_PORTFOLIO_PHOTOGRAPHER_PASSWORD needs 12+ characters',
    );
  }
  const admin = process.env.SEED_PORTFOLIO_ADMIN_EMAIL
    ? await prisma.user.findUnique({
        where: { email: process.env.SEED_PORTFOLIO_ADMIN_EMAIL.toLowerCase() },
      })
    : await prisma.user.findFirst({
        where: { role: 'ADMIN' },
        orderBy: { createdAt: 'asc' },
      });
  if (!admin || admin.role !== 'ADMIN') {
    throw new Error(
      'Create an admin with pnpm db:seed before seeding portfolio.',
    );
  }
  await ensureBucket();

  const passwordHash = password ? await hashPassword(password) : undefined;
  const profiles = new Map<string, { userId: string; profileId: string }>();
  for (const photographer of photographers) {
    profiles.set(
      photographer.email,
      await ensurePhotographer(photographer, passwordHash),
    );
  }

  for (const sample of portfolios) {
    const profile = sample.photographerEmail
      ? profiles.get(sample.photographerEmail)
      : undefined;
    const item = await prisma.portfolio.upsert({
      where: { slug: sample.slug },
      create: {
        slug: sample.slug,
        title: sample.title,
        description: sample.description,
        status: sample.status,
        sortOrder: sample.sortOrder,
        photographerId: profile?.profileId,
      },
      update: {},
    });
    for (const [sortOrder, photo] of sample.photos.entries()) {
      const data = await readFile(
        new URL(`./seed-assets/${photo.asset}`, import.meta.url),
      );
      const objectKey = `portfolio/seed/${sample.slug}/${photo.asset}`;
      await storage.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Body: data,
          ContentType: 'image/jpeg',
          ContentLength: data.length,
        }),
      );
      await prisma.portfolioPhoto.upsert({
        where: { objectKey },
        create: {
          portfolioId: item.id,
          uploaderUserId: profile?.userId ?? admin.id,
          objectKey,
          originalName: photo.asset,
          contentType: 'image/jpeg',
          sizeBytes: data.length,
          width: assets[photo.asset].width,
          height: assets[photo.asset].height,
          alt: photo.alt,
          sortOrder,
          status: 'READY',
          uploadExpiresAt: new Date(),
        },
        update: {
          contentType: 'image/jpeg',
          sizeBytes: data.length,
          width: assets[photo.asset].width,
          height: assets[photo.asset].height,
          status: 'READY',
        },
      });
    }
  }
  console.info(
    `Portfolio seed completed: ${portfolios.length} portfolios, ${portfolios.reduce((sum, item) => sum + item.photos.length, 0)} photos, ${photographers.length} photographers.`,
  );
}

try {
  await main();
} finally {
  storage.destroy();
  await prisma.$disconnect();
}
