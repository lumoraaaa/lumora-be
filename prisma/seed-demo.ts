import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectsCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { fakerVI } from '@faker-js/faker';
import {
  PrismaClient,
  type Prisma,
  type ShootStatus,
} from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { DEFAULT_CHECKLIST } from '../src/modules/workspace/checklist-template.js';
import { demoAddOns, demoCategories, demoPackages } from './demo/catalog.js';
import { demoArticles, portfolioStories } from './demo/content.js';
import {
  demoPhotographers,
  reviewBodies,
  supportSubjects,
} from './demo/people.js';

const preset =
  process.argv.find((arg) => arg.startsWith('--preset='))?.split('=')[1] ??
  'demo';
const fresh = process.argv.includes('--fresh');
if (preset !== 'small' && preset !== 'demo')
  throw new Error('Preset phải là small hoặc demo.');
/**
 * SEED_DEMO_ALLOW_REMOTE=true cho phép seed vào database/S3 không phải local
 * (ví dụ server demo). Khi đó bắt buộc SEED_DEMO_PASSWORD (≥12 ký tự) thay cho
 * mật khẩu mặc định công khai của các tài khoản demo.
 */
const allowRemote = process.env.SEED_DEMO_ALLOW_REMOTE === 'true';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const demoPasswordPlain = process.env.SEED_DEMO_PASSWORD || 'Demo@123';
if (allowRemote && (process.env.SEED_DEMO_PASSWORD ?? '').length < 12)
  throw new Error(
    'SEED_DEMO_ALLOW_REMOTE=true cần SEED_DEMO_PASSWORD dài ít nhất 12 ký tự.',
  );
if (
  !allowRemote &&
  process.env.NODE_ENV !== 'development' &&
  process.env.NODE_ENV !== 'test'
)
  throw new Error('Demo seed chỉ chạy với NODE_ENV=development hoặc test.');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Thiếu DATABASE_URL.');
const url = new URL(databaseUrl);
if (!allowRemote && !LOCAL_HOSTS.includes(url.hostname))
  throw new Error('Demo seed chỉ được kết nối PostgreSQL trên máy local.');
if (url.pathname !== '/lumora')
  throw new Error('Demo seed chỉ được chạy trên database local tên lumora.');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});
const bucket = process.env.STORAGE_S3_BUCKET ?? 'lumora-portfolio';
const storageEndpoint = new URL(
  process.env.STORAGE_S3_ENDPOINT ?? 'http://localhost:9000',
);
if (!allowRemote && !LOCAL_HOSTS.includes(storageEndpoint.hostname))
  throw new Error('Demo seed chỉ được ghi vào S3 trên máy local.');
const storage = new S3Client({
  endpoint: storageEndpoint.toString(),
  region: process.env.STORAGE_S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.STORAGE_S3_ACCESS_KEY ?? 'lumora_local',
    secretAccessKey: process.env.STORAGE_S3_SECRET_KEY ?? 'lumora_local_secret',
  },
});
fakerVI.seed(20261201);
let state = 20261201;
function random() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const choose = <T>(items: readonly T[]) =>
  items[Math.floor(random() * items.length)];
const DAY = 86_400_000;
const MINUTE = 60_000;
const ZONE = 'Asia/Ho_Chi_Minh';
// Tạo formatter một lần: dateKey được gọi hàng triệu lần khi lên lịch demo,
// mỗi lần `new Intl.DateTimeFormat` giữ bộ nhớ native khiến tiến trình phình
// tới ~5 GB và làm VPS bị treo.
const dateKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dateKey = (value: Date) => dateKeyFormat.format(value);
const localDate = (day: string, minute: number) =>
  new Date(
    `${day}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00+07:00`,
  );
const weekdays = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

async function ensureBucket() {
  // Bucket từ xa (R2, S3) phải được tạo sẵn; token thường không có quyền tạo.
  if (allowRemote) return;
  try {
    await storage.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await storage.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

/** Kích thước object nếu đã có trên kho ảnh, undefined nếu chưa có. */
async function objectSize(key: string) {
  try {
    const head = await storage.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    return head.ContentLength ?? 0;
  } catch {
    return undefined;
  }
}

/**
 * Bảo đảm object có trên kho ảnh. Bucket R2 dùng chung giữa local và VPS nên
 * ảnh demo thường đã được tải lên từ trước: khi đó chỉ kiểm tra (HEAD), không
 * tải lại.
 */
async function ensureAsset(key: string, name: string) {
  const size = await objectSize(key);
  if (size !== undefined) return size;
  const bytes = await readFile(
    new URL(`./seed-assets/${name}`, import.meta.url),
  );
  await storage.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: 'image/jpeg',
      ContentLength: bytes.length,
    }),
  );
  return bytes.length;
}

async function clearDemoBookings() {
  await prisma.photographerTimeBlock.deleteMany({
    where: {
      reason: 'Demo · nghỉ phép',
      photographer: { user: { email: { endsWith: '@studio.demo' } } },
    },
  });
  await prisma.customerNote.deleteMany({
    where: {
      body: { startsWith: 'Demo CRM:' },
      customer: { email: { endsWith: '@studio.demo' } },
    },
  });
  const bookings = await prisma.shootBooking.findMany({
    where: { code: { startsWith: 'LM-DEMO-' } },
    select: { id: true, photos: { select: { objectKey: true } } },
  });
  const ids = bookings.map((booking) => booking.id);
  const keys = bookings.flatMap((booking) =>
    booking.photos.map((photo) => photo.objectKey),
  );
  for (let start = 0; start < keys.length; start += 500)
    await storage.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: keys.slice(start, start + 500).map((Key) => ({ Key })),
        },
      }),
    );
  if (ids.length) {
    // Các bảng có FK Restrict/SetNull được xử lý trước; phần còn lại Cascade theo schema.
    await prisma.$transaction(
      async (tx) => {
        await tx.invoice.deleteMany({ where: { bookingId: { in: ids } } });
        await tx.refund.deleteMany({
          where: { payment: { bookingId: { in: ids } } },
        });
        await tx.paymentTransaction.deleteMany({
          where: { payment: { bookingId: { in: ids } } },
        });
        await tx.bankTransaction.deleteMany({
          where: { payment: { bookingId: { in: ids } } },
        });
        await tx.payment.deleteMany({ where: { bookingId: { in: ids } } });
        await tx.supportTicket.deleteMany({
          where: { bookingId: { in: ids } },
        });
        await tx.shootBooking.deleteMany({ where: { id: { in: ids } } });
      },
      { timeout: 120_000 },
    );
  }
  console.log(
    `Đã làm mới ${ids.length} lịch demo; không xóa dữ liệu ngoài namespace demo.`,
  );
}

async function seedCatalog() {
  const existing = await prisma.serviceCategory.findMany({
    select: { slug: true },
  });
  let sortOrder = existing.length + 1;
  for (const category of demoCategories)
    await prisma.serviceCategory.upsert({
      where: { slug: category.slug },
      create: { ...category, sortOrder: sortOrder++ },
      update: {},
    });
  const categories = new Map(
    (await prisma.serviceCategory.findMany()).map((category) => [
      category.slug,
      category.id,
    ]),
  );
  for (const [
    categorySlug,
    slug,
    name,
    priceVnd,
    durationMinutes,
    deliveredPhotoCount,
    editedPhotoCount,
    deliveryDays,
    summary,
  ] of demoPackages) {
    const categoryId = categories.get(categorySlug);
    if (!categoryId) throw new Error(`Thiếu danh mục ${categorySlug}`);
    await prisma.servicePackage.upsert({
      where: { slug },
      create: {
        categoryId,
        slug,
        name,
        summary,
        description: summary,
        priceVnd,
        durationMinutes,
        deliveredPhotoCount,
        editedPhotoCount,
        deliveryDays,
        status: 'PUBLISHED',
        styleTags: [categorySlug],
      },
      update: {},
    });
  }
  const packages = await prisma.servicePackage.findMany({
    where: { status: 'PUBLISHED', category: { isActive: true } },
  });
  for (const [index, servicePackage] of packages.entries()) {
    const choices =
      index % 3 === 0
        ? demoAddOns.slice(0, 2)
        : demoAddOns.slice(index % 2, (index % 2) + 1);
    for (const choice of choices) {
      const exists = await prisma.serviceAddOn.findFirst({
        where: { packageId: servicePackage.id, name: choice.name },
        select: { id: true },
      });
      if (!exists)
        await prisma.serviceAddOn.create({
          data: {
            packageId: servicePackage.id,
            name: choice.name,
            priceVnd: choice.priceVnd,
            description: 'Tùy chọn bổ sung cho buổi chụp.',
          },
        });
    }
  }
  return prisma.servicePackage.findMany({
    where: { status: 'PUBLISHED', category: { isActive: true } },
    include: { addOns: { where: { isActive: true } }, category: true },
    orderBy: { slug: 'asc' },
  });
}

async function seedPeople() {
  const demoPassword = await hashPassword(demoPasswordPlain);
  const admin = await prisma.user.upsert({
    where: { email: 'admin@studio.demo' },
    create: {
      email: 'admin@studio.demo',
      name: 'Quản trị Lumora',
      role: 'ADMIN',
      status: 'ACTIVE',
      passwordHash: demoPassword,
    },
    update: { passwordHash: demoPassword, status: 'ACTIVE' },
  });
  if (admin.role !== 'ADMIN')
    throw new Error('Email admin demo đã thuộc role khác.');
  for (const [index, person] of demoPhotographers.entries()) {
    const email =
      index === 0
        ? 'photographer@studio.demo'
        : `demo-photographer-${String(index + 1).padStart(2, '0')}@studio.demo`;
    const user = await prisma.user.upsert({
      where: { email },
      create: {
        email,
        name: person.name,
        role: 'PHOTOGRAPHER',
        status: 'ACTIVE',
        passwordHash:
          index === 0
            ? demoPassword
            : await hashPassword(randomBytes(20).toString('base64url')),
      },
      update:
        index === 0 ? { passwordHash: demoPassword, status: 'ACTIVE' } : {},
    });
    if (user.role !== 'PHOTOGRAPHER')
      throw new Error(`Email ${email} đã thuộc role khác.`);
    const profile = await prisma.photographerProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        displayName: person.name,
        headline: person.headline,
        bio: `${person.years} năm kinh nghiệm. Yêu thích những khoảnh khắc chân thật và ánh sáng tự nhiên.`,
        specialties: [...person.specialties],
        styles: [...person.specialties],
        experienceYears: person.years,
        serviceAreas: ['TP. Hồ Chí Minh'],
        isAvailable: true,
        maxShootsPerDay: 3,
      },
      update: {},
    });
    if (
      !(await prisma.photographerWeeklyHours.count({
        where: { photographerId: profile.id },
      }))
    )
      await prisma.photographerWeeklyHours.createMany({
        data: [1, 2, 3, 4, 5, 6].map((weekday) => ({
          photographerId: profile.id,
          weekday,
          startMinute: 9 * 60,
          endMinute: 18 * 60,
        })),
      });
    const equipment = [
      {
        category: 'CAMERA' as const,
        name: index % 2 ? 'Canon EOS R6 Mark II' : 'Sony Alpha 7 IV',
      },
      { category: 'LENS' as const, name: 'Ống kính 85mm f/1.4' },
      { category: 'LIGHTING' as const, name: 'Đèn Godox AD600 và softbox' },
      { category: 'LENS' as const, name: 'Ống kính 35mm f/1.8' },
      { category: 'OTHER' as const, name: 'Chân máy Manfrotto' },
    ];
    const existingEquipment = new Set(
      (
        await prisma.photographerEquipment.findMany({
          where: { photographerId: profile.id },
          select: { name: true },
        })
      ).map((item) => item.name),
    );
    const missingEquipment = equipment.flatMap((item, sortOrder) =>
      existingEquipment.has(item.name)
        ? []
        : [{ ...item, photographerId: profile.id, sortOrder }],
    );
    if (missingEquipment.length)
      await prisma.photographerEquipment.createMany({ data: missingEquipment });
  }
  const targetCustomers = preset === 'small' ? 20 : 150;
  const users: Prisma.UserCreateManyInput[] = [];
  const existingEmails = new Set(
    (await prisma.user.findMany({ select: { email: true } })).map(
      (user) => user.email,
    ),
  );
  const demoCustomer = 'customer@studio.demo';
  if (!existingEmails.has(demoCustomer))
    users.push({
      email: demoCustomer,
      name: 'Nguyễn Minh Anh',
      phone: '0901234567',
      role: 'CUSTOMER',
      status: 'ACTIVE',
      customerTags: ['Khách quen'],
      passwordHash: demoPassword,
    });
  for (let index = 2; index <= targetCustomers; index++) {
    const email = `demo-customer-${String(index).padStart(3, '0')}@studio.demo`;
    if (existingEmails.has(email)) continue;
    const prefix = choose(['03', '05', '07', '08', '09']);
    const phone =
      prefix +
      String(fakerVI.number.int({ min: 0, max: 99_999_999 })).padStart(8, '0');
    users.push({
      email,
      name: fakerVI.person.fullName(),
      phone,
      role: 'CUSTOMER',
      status: 'ACTIVE',
      customerTags:
        index % 11 === 0 ? ['VIP'] : index % 7 === 0 ? ['Gia đình'] : [],
      passwordHash: await hashPassword(randomBytes(20).toString('base64url')),
    });
  }
  for (let start = 0; start < users.length; start += 100)
    await prisma.user.createMany({
      data: users.slice(start, start + 100),
      skipDuplicates: true,
    });
  const customers = await prisma.user.findMany({
    where: { email: { endsWith: '@studio.demo' }, role: 'CUSTOMER' },
    orderBy: { email: 'asc' },
  });
  const photographers = await prisma.photographerProfile.findMany({
    where: {
      isAvailable: true,
      user: { status: 'ACTIVE' },
      weeklyHours: { some: {} },
    },
    include: { user: true, weeklyHours: true, timeBlocks: true },
    orderBy: { displayName: 'asc' },
  });
  return { admin, customers, photographers };
}

type Package = Awaited<ReturnType<typeof seedCatalog>>[number];
type People = Awaited<ReturnType<typeof seedPeople>>;

async function seedContent(people: People) {
  for (const [index, sample] of portfolioStories.entries()) {
    const email =
      index === 0
        ? 'photographer@studio.demo'
        : `demo-photographer-${String(index + 1).padStart(2, '0')}@studio.demo`;
    const photographer = people.photographers.find(
      (person) => person.user.email === email,
    );
    if (!photographer) continue;
    const slug = `demo-staff-portfolio-${String(index + 1).padStart(2, '0')}`;
    const portfolio = await prisma.portfolio.upsert({
      where: { slug },
      create: {
        slug,
        title: sample.title,
        description: `${sample.title} qua góc nhìn của ${photographer.displayName}.`,
        status: 'APPROVED',
        sortOrder: 20 + index,
        photographerId: photographer.id,
        reviewedAt: new Date(),
        reviewedById: people.admin.id,
      },
      update: {},
    });
    for (const [sortOrder, name] of sample.assets.entries()) {
      const objectKey = `portfolio/demo-staff/${slug}/${name}`;
      if (await prisma.portfolioPhoto.count({ where: { objectKey } })) continue;
      const sizeBytes = await ensureAsset(objectKey, name);
      await prisma.portfolioPhoto.create({
        data: {
          portfolioId: portfolio.id,
          uploaderUserId: photographer.userId,
          objectKey,
          originalName: name,
          contentType: 'image/jpeg',
          sizeBytes,
          alt: sample.title,
          sortOrder,
          status: 'READY',
          uploadExpiresAt: new Date(),
        },
      });
    }
  }
  for (const story of demoArticles) {
    if (
      await prisma.article.findUnique({
        where: { slug: story.slug },
        select: { id: true },
      })
    )
      continue;
    const objectKey = `articles/demo-seed/${story.slug}/${story.cover}`;
    const sizeBytes = await ensureAsset(objectKey, story.cover);
    await prisma.$transaction(async (tx) => {
      const article = await tx.article.create({
        data: {
          authorId: people.admin.id,
          slug: story.slug,
          title: story.title,
          excerpt: story.excerpt,
          status: 'PUBLISHED',
          publishedAt: new Date(),
          content: {
            type: 'doc',
            content: story.paragraphs.map((paragraph) => ({
              type: 'paragraph',
              content: [{ type: 'text', text: paragraph }],
            })),
          },
        },
      });
      const cover = await tx.articleAsset.create({
        data: {
          articleId: article.id,
          objectKey,
          originalName: story.cover,
          contentType: 'image/jpeg',
          sizeBytes,
          status: 'READY',
          uploadExpiresAt: new Date(),
        },
      });
      await tx.article.update({
        where: { id: article.id },
        data: { coverAssetId: cover.id },
      });
    });
  }
}

type Plan = {
  id: string;
  code: string;
  customerId: string;
  photographerId: string;
  package: Package;
  startAt: Date;
  endAt: Date;
  status: ShootStatus;
  paymentOption: 'PAY_NOW' | 'PAY_LATER';
  addOn: Package['addOns'][number] | null;
  total: number;
  createdAt: Date;
};

function dayWeight(day: Date, servicePackage: Package) {
  const month = Number(dateKey(day).slice(5, 7));
  const weekday = new Date(day.getTime() + 7 * 60 * MINUTE).getUTCDay();
  let weight = weekday === 6 ? 2.5 : 1;
  if (
    servicePackage.category.slug === 'cuoi' &&
    [2, 3, 4, 9, 10, 11, 12].includes(month)
  )
    weight *= 2.5;
  if (servicePackage.category.slug === 'ky-yeu' && [3, 4, 5].includes(month))
    weight *= 3;
  if (servicePackage.category.slug === 'gia-dinh' && [1, 2, 12].includes(month))
    weight *= 1.8;
  return weight;
}

function chooseDay(days: Date[], servicePackage: Package) {
  const total = days.reduce(
    (sum, day) => sum + dayWeight(day, servicePackage),
    0,
  );
  let point = random() * total;
  for (const day of days) {
    point -= dayWeight(day, servicePackage);
    if (point <= 0) return day;
  }
  return days.at(-1)!;
}

async function planBookings(packages: Package[], people: People) {
  const target = preset === 'small' ? 60 : 800;
  const otherCount = await prisma.shootBooking.count({
    where: {
      OR: [{ code: null }, { NOT: { code: { startsWith: 'LM-DEMO-' } } }],
    },
  });
  const desired = Math.max(0, target - otherCount);
  const existingCodes = new Set(
    (
      await prisma.shootBooking.findMany({
        where: { code: { startsWith: 'LM-DEMO-' } },
        select: { code: true },
      })
    ).map((item) => item.code),
  );
  if (existingCodes.size >= desired) return [];
  const now = new Date();
  const today = localDate(dateKey(now), 0);
  const studio = await prisma.studioSettings.findUnique({
    where: { id: 'lumora' },
  });
  if (!studio)
    throw new Error('Thiếu StudioSettings. Chạy pnpm db:seed trước.');
  const hours = (studio.openingHours ?? {}) as Record<string, string>;
  const days = Array.from(
    { length: 426 },
    (_, index) => new Date(today.getTime() + (index - 365) * DAY),
  ).filter(
    (day) =>
      typeof hours[
        weekdays[new Date(day.getTime() + 7 * 60 * MINUTE).getUTCDay()]
      ] === 'string',
  );
  const occupied = new Map<string, { start: number; end: number }[]>();
  const existing = await prisma.shootBooking.findMany({
    select: { photographerId: true, startAt: true, endAt: true },
  });
  for (const item of existing) {
    const key = `${item.photographerId}:${dateKey(item.startAt)}`;
    occupied.set(key, [
      ...(occupied.get(key) ?? []),
      { start: item.startAt.getTime(), end: item.endAt.getTime() },
    ]);
  }
  const plans: Plan[] = [];
  for (let index = 1; index <= desired; index++) {
    const code = `LM-DEMO-${String(index).padStart(4, '0')}`;
    if (existingCodes.has(code)) continue;
    let found: Plan | null = null;
    for (let attempt = 0; attempt < 300 && !found; attempt++) {
      const servicePackage =
        index === 1
          ? (packages.find((item) => item.slug === 'profile-ca-nhan') ??
            choose(packages))
          : choose(packages);
      const day =
        (index === 21 || index === 22) && attempt < 50
          ? (days.find(
              (candidate) =>
                candidate.getTime() >=
                today.getTime() - (index === 21 ? 30 : 90) * DAY,
            ) ?? chooseDay(days, servicePackage))
          : index <= 20 && attempt < 50
            ? (days.find(
                (candidate) =>
                  candidate.getTime() ===
                  today.getTime() + ((index - 1) % 7) * DAY,
              ) ?? chooseDay(days, servicePackage))
            : chooseDay(days, servicePackage);
      const dayText = dateKey(day);
      const weekday = new Date(day.getTime() + 7 * 60 * MINUTE).getUTCDay();
      const studioRange = hours[weekdays[weekday]]?.match(
        /^(\d\d):(\d\d)-(\d\d):(\d\d)$/,
      );
      if (!studioRange) continue;
      const open = Number(studioRange[1]) * 60 + Number(studioRange[2]);
      const close = Number(studioRange[3]) * 60 + Number(studioRange[4]);
      const slots = [9, 10, 11, 12, 13, 14, 15, 16, 17]
        .map((hour) => hour * 60)
        .filter(
          (minute) =>
            minute >= open && minute + servicePackage.durationMinutes <= close,
        );
      if (!slots.length) continue;
      const minute = choose(slots);
      const startAt = localDate(dayText, minute);
      const endAt = new Date(
        startAt.getTime() + servicePackage.durationMinutes * MINUTE,
      );
      const photographer =
        index === 1
          ? (people.photographers.find(
              (item) => item.user.email === 'photographer@studio.demo',
            ) ?? choose(people.photographers))
          : choose(people.photographers);
      const weekly = photographer.weeklyHours.filter(
        (shift) => shift.weekday === weekday,
      );
      if (
        !weekly.some(
          (shift) =>
            shift.startMinute <= minute &&
            minute + servicePackage.durationMinutes <= shift.endMinute,
        )
      )
        continue;
      if (
        photographer.timeBlocks.some(
          (block) => block.startAt < endAt && block.endAt > startAt,
        )
      )
        continue;
      const key = `${photographer.id}:${dayText}`;
      const taken = occupied.get(key) ?? [];
      const buffer = studio.bookingBufferMinutes * MINUTE;
      if (
        taken.length >= photographer.maxShootsPerDay ||
        taken.some(
          (item) =>
            item.start < endAt.getTime() + buffer &&
            item.end > startAt.getTime() - buffer,
        )
      )
        continue;
      const customer =
        index <= 3 || index === 21 || index === 22
          ? people.customers.find(
              (person) => person.email === 'customer@studio.demo',
            )!
          : choose(people.customers);
      const past = endAt < now;
      const roll = random();
      let status: ShootStatus =
        index === 21 || index === 22
          ? 'COMPLETED'
          : past
            ? roll < 0.75
              ? 'COMPLETED'
              : roll < 0.85
                ? 'CANCELLED'
                : roll < 0.94
                  ? 'EDITING'
                  : 'DELIVERED'
            : roll < 0.52
              ? 'CONFIRMED'
              : 'ASSIGNED';
      if (
        past &&
        now.getTime() - endAt.getTime() < 7 * DAY &&
        ['COMPLETED', 'DELIVERED'].includes(status)
      )
        status = 'EDITING';
      const addOn =
        servicePackage.addOns.length && random() < 0.28
          ? choose(servicePackage.addOns)
          : null;
      const paymentOption = random() < 0.32 ? 'PAY_NOW' : 'PAY_LATER';
      found = {
        id: randomUUID(),
        code,
        customerId: customer.id,
        photographerId: photographer.id,
        package: servicePackage,
        startAt,
        endAt,
        status,
        paymentOption,
        addOn,
        total: servicePackage.priceVnd + (addOn?.priceVnd ?? 0),
        createdAt: new Date(
          Math.min(
            now.getTime() - DAY,
            startAt.getTime() - (7 + Math.floor(random() * 35)) * DAY,
          ),
        ),
      };
      occupied.set(key, [
        ...taken,
        { start: startAt.getTime(), end: endAt.getTime() },
      ]);
    }
    if (!found) throw new Error(`Không tìm được lịch hợp lệ cho ${code}.`);
    plans.push(found);
  }
  return plans;
}

async function seedBookings(plans: Plan[], people: People) {
  const customerById = new Map(
    people.customers.map((person) => [person.id, person]),
  );
  const photographerUserById = new Map(
    people.photographers.map((person) => [person.id, person.userId]),
  );
  const history = (plan: Plan): Prisma.ShootStatusHistoryCreateManyInput[] => {
    const flow: ShootStatus[] = ['CONFIRMED'];
    if (plan.status === 'CANCELLED') flow.push('CANCELLED');
    else {
      if (plan.status !== 'CONFIRMED') flow.push('ASSIGNED');
      if (['EDITING', 'DELIVERED', 'COMPLETED'].includes(plan.status))
        flow.push('IN_PROGRESS', 'SHOT', 'PHOTO_SELECTION', 'EDITING');
      if (['DELIVERED', 'COMPLETED'].includes(plan.status))
        flow.push('DELIVERED');
      if (plan.status === 'COMPLETED') flow.push('COMPLETED');
    }
    const stageTime = (status: ShootStatus) => {
      switch (status) {
        case 'CONFIRMED':
          return plan.createdAt;
        case 'ASSIGNED':
          return new Date(plan.createdAt.getTime() + 3_600_000);
        case 'IN_PROGRESS':
          return plan.startAt;
        case 'SHOT':
          return plan.endAt;
        case 'PHOTO_SELECTION':
          return new Date(
            Math.min(Date.now(), plan.endAt.getTime() + 12 * 3_600_000),
          );
        case 'EDITING':
          return new Date(Math.min(Date.now(), plan.endAt.getTime() + DAY));
        case 'DELIVERED':
          return new Date(plan.endAt.getTime() + 5 * DAY);
        case 'COMPLETED':
          return new Date(plan.endAt.getTime() + 6 * DAY);
        case 'CANCELLED':
          return new Date(plan.startAt.getTime() - 3 * DAY);
        default:
          return plan.createdAt;
      }
    };
    return flow.map((status, index) => ({
      bookingId: plan.id,
      actorId: ['CONFIRMED', 'CANCELLED', 'COMPLETED'].includes(status)
        ? plan.customerId
        : (photographerUserById.get(plan.photographerId) ?? people.admin.id),
      fromStatus: index ? flow[index - 1] : null,
      toStatus: status,
      createdAt: stageTime(status),
    }));
  };
  const studio = await prisma.studioSettings.findUniqueOrThrow({
    where: { id: 'lumora' },
  });
  for (let start = 0; start < plans.length; start += 100) {
    const batch = plans.slice(start, start + 100);
    await prisma.$transaction(
      async (tx) => {
        await tx.shootBooking.createMany({
          data: batch.map((plan): Prisma.ShootBookingCreateManyInput => {
            const customer = customerById.get(plan.customerId)!;
            return {
              id: plan.id,
              code: plan.code,
              customerId: customer.id,
              createdById: customer.id,
              photographerId: plan.photographerId,
              packageId: plan.package.id,
              customerName: customer.name,
              customerEmail: customer.email,
              customerPhone: customer.phone,
              location: 'Lumora Studio, Quận 3, TP. Hồ Chí Minh',
              note: 'Mong muốn bộ ảnh tự nhiên, tông màu ấm và thoải mái khi chụp.',
              brief:
                'Ưu tiên ánh sáng tự nhiên, trao đổi với khách trước khi bắt đầu.',
              startAt: plan.startAt,
              endAt: plan.endAt,
              status: plan.status,
              paymentOption: plan.paymentOption,
              packageNameSnapshot: plan.package.name,
              basePriceSnapshotVnd: plan.package.priceVnd,
              priceSnapshotVnd: plan.total,
              durationSnapshotMinutes: plan.package.durationMinutes,
              deliveredPhotoSnapshotCount: plan.package.deliveredPhotoCount,
              editedPhotoSnapshotCount: plan.package.editedPhotoCount,
              deliveryDaysSnapshot: plan.package.deliveryDays,
              deliveryDueAt: new Date(
                plan.startAt.getTime() + plan.package.deliveryDays * DAY,
              ),
              bookingBufferSnapshotMinutes: studio.bookingBufferMinutes,
              reschedulePolicySnapshot: studio.reschedulePolicy,
              rescheduleCutoffHoursSnapshot: studio.rescheduleCutoffHours,
              cancellationPolicySnapshot: studio.cancellationPolicy,
              deliveredAt: ['DELIVERED', 'COMPLETED'].includes(plan.status)
                ? new Date(
                    plan.endAt.getTime() +
                      Math.min(plan.package.deliveryDays, 5) * DAY,
                  )
                : null,
              selectionSubmittedAt: [
                'EDITING',
                'DELIVERED',
                'COMPLETED',
              ].includes(plan.status)
                ? new Date(
                    plan.endAt.getTime() +
                      Math.min(
                        DAY,
                        Math.max(0, Date.now() - plan.endAt.getTime()),
                      ),
                  )
                : null,
              customerApprovedAt:
                plan.status === 'COMPLETED'
                  ? new Date(
                      plan.endAt.getTime() +
                        Math.min(plan.package.deliveryDays + 1, 7) * DAY,
                    )
                  : null,
              cancelledAt:
                plan.status === 'CANCELLED'
                  ? new Date(plan.startAt.getTime() - 3 * DAY)
                  : null,
              cancelledBy: plan.status === 'CANCELLED' ? 'CUSTOMER' : null,
              cancellationReason:
                plan.status === 'CANCELLED'
                  ? 'Khách thay đổi kế hoạch cá nhân.'
                  : null,
              createdAt: plan.createdAt,
            };
          }),
        });
        await tx.bookingAddOn.createMany({
          data: batch
            .filter((plan) => plan.addOn)
            .map((plan) => ({
              bookingId: plan.id,
              addOnId: plan.addOn!.id,
              nameSnapshot: plan.addOn!.name,
              priceSnapshotVnd: plan.addOn!.priceVnd,
            })),
        });
        await tx.shootStatusHistory.createMany({
          data: batch.flatMap(history),
        });
        await tx.shootChecklistItem.createMany({
          data: batch.flatMap((plan) =>
            DEFAULT_CHECKLIST.map((item) => {
              const isDone =
                ['COMPLETED', 'DELIVERED'].includes(plan.status) ||
                (plan.status === 'EDITING' &&
                  ['PREPARE', 'SHOOT'].includes(item.stage));
              return {
                ...item,
                bookingId: plan.id,
                isDone,
                doneAt: isDone ? new Date(plan.endAt.getTime() + DAY) : null,
              };
            }),
          ),
        });
        await tx.shootMessage.createMany({
          data: batch
            .filter((_, index) => index % 10 === 0)
            .map((plan) => ({
              bookingId: plan.id,
              authorId: plan.customerId,
              body: 'Mình muốn ảnh tự nhiên, tông sáng ấm. Nhờ studio tư vấn thêm về trang phục nhé!',
              createdAt: plan.createdAt,
            })),
        });
        await tx.shootActivity.createMany({
          data: batch
            .filter((_, index) => index % 10 === 0)
            .map((plan) => ({
              bookingId: plan.id,
              actorId: plan.customerId,
              type: 'BRIEF_UPDATED',
              message: 'Khách đã chia sẻ mong muốn về phong cách buổi chụp.',
              createdAt: plan.createdAt,
            })),
        });
      },
      { timeout: 120_000 },
    );
    console.log(
      `Booking: ${Math.min(start + 100, plans.length)}/${plans.length}`,
    );
  }
}

async function seedRelated(people: People) {
  const bookings = await prisma.shootBooking.findMany({
    where: { code: { startsWith: 'LM-DEMO-' } },
    include: { customer: true, addOns: true },
    orderBy: { code: 'asc' },
  });
  const admin = people.admin;
  const payments: Prisma.PaymentCreateManyInput[] = [];
  const reviews: Prisma.BookingReviewCreateManyInput[] = [];
  const notifications: Prisma.NotificationCreateManyInput[] = [];
  const notes: Prisma.CustomerNoteCreateManyInput[] = [];
  for (const [index, booking] of bookings.entries()) {
    const paid =
      ['COMPLETED', 'DELIVERED', 'EDITING'].includes(booking.status) ||
      (booking.startAt > new Date() && booking.paymentOption === 'PAY_NOW');
    const isRefund =
      booking.status === 'CANCELLED' &&
      booking.paymentOption === 'PAY_NOW' &&
      index % 7 === 0;
    if (
      (paid || isRefund) &&
      !(await prisma.payment.count({ where: { bookingId: booking.id } }))
    )
      payments.push({
        bookingId: booking.id,
        kind: booking.paymentOption === 'PAY_NOW' ? 'PREPAY' : 'FINAL',
        method:
          booking.paymentOption === 'PAY_NOW'
            ? 'SANDBOX'
            : index % 3 === 0
              ? 'BANK_TRANSFER'
              : 'CASH',
        status: isRefund ? 'REFUNDED' : 'SUCCEEDED',
        amountVnd: booking.priceSnapshotVnd!,
        receivedVnd: booking.priceSnapshotVnd!,
        recordedById: booking.paymentOption === 'PAY_LATER' ? admin.id : null,
        createdAt:
          booking.startAt > new Date()
            ? booking.createdAt
            : new Date(booking.endAt.getTime() + DAY),
      });
    if (
      booking.status === 'COMPLETED' &&
      index % 5 < 3 &&
      !(await prisma.bookingReview.count({ where: { bookingId: booking.id } }))
    )
      reviews.push({
        bookingId: booking.id,
        customerId: booking.customerId!,
        rating: index % 11 === 0 ? 3 : index % 4 === 0 ? 4 : 5,
        title:
          index % 2 ? 'Một trải nghiệm đáng nhớ' : 'Rất hài lòng với bộ ảnh',
        body: reviewBodies[index % reviewBodies.length],
        status: index % 8 === 0 ? 'PENDING' : 'APPROVED',
        adminResponse:
          index % 7 === 0
            ? 'Lumora cảm ơn bạn đã tin tưởng và chia sẻ cảm nhận!'
            : null,
        reviewedById: index % 8 === 0 ? null : admin.id,
        reviewedAt:
          index % 8 === 0 ? null : new Date(booking.endAt.getTime() + 8 * DAY),
        createdAt: new Date(booking.endAt.getTime() + 7 * DAY),
      });
    if (
      index % 13 === 0 &&
      !(await prisma.notification.count({
        where: { bookingId: booking.id, userId: booking.customerId! },
      }))
    )
      notifications.push({
        userId: booking.customerId!,
        bookingId: booking.id,
        type:
          booking.status === 'COMPLETED' ? 'DELIVERY_APPROVED' : 'SHOOT_STATUS',
        title: 'Cập nhật lịch chụp',
        body: `Lịch ${booking.code} đã được cập nhật.`,
        createdAt: new Date(Math.min(Date.now(), booking.startAt.getTime())),
      });
    if (
      index % 27 === 0 &&
      booking.customerId &&
      !(await prisma.customerNote.count({
        where: {
          customerId: booking.customerId,
          body: { startsWith: 'Demo CRM:' },
        },
      }))
    )
      notes.push({
        customerId: booking.customerId,
        authorId: admin.id,
        body: 'Demo CRM: Khách quan tâm ảnh tự nhiên; ưu tiên trao đổi trước về trang phục và màu ảnh.',
        pinned: index % 54 === 0,
      });
  }
  for (let start = 0; start < payments.length; start += 100)
    await prisma.payment.createMany({
      data: payments.slice(start, start + 100),
    });
  const sandboxPayments = await prisma.payment.findMany({
    where: {
      booking: { code: { startsWith: 'LM-DEMO-' } },
      method: 'SANDBOX',
      transactions: { none: {} },
    },
    select: { id: true, amountVnd: true, createdAt: true },
  });
  for (let start = 0; start < sandboxPayments.length; start += 100)
    await prisma.paymentTransaction.createMany({
      data: sandboxPayments.slice(start, start + 100).map((payment) => ({
        paymentId: payment.id,
        providerEventId: `DEMO:${payment.id}`,
        amountVnd: payment.amountVnd,
        outcome: 'SUCCEEDED',
        createdAt: payment.createdAt,
      })),
    });
  for (let start = 0; start < reviews.length; start += 100)
    await prisma.bookingReview.createMany({
      data: reviews.slice(start, start + 100),
    });
  const approvedReviews = await prisma.bookingReview.findMany({
    where: {
      booking: { code: { startsWith: 'LM-DEMO-' } },
      status: 'APPROVED',
      events: { none: {} },
    },
    select: { id: true, reviewedAt: true, adminResponse: true },
  });
  for (let start = 0; start < approvedReviews.length; start += 100)
    await prisma.bookingReviewEvent.createMany({
      data: approvedReviews.slice(start, start + 100).map((review) => ({
        reviewId: review.id,
        actorId: admin.id,
        action: 'APPROVED',
        detail: review.adminResponse,
        createdAt: review.reviewedAt ?? new Date(),
      })),
    });
  if (notifications.length)
    await prisma.notification.createMany({ data: notifications });
  if (notes.length) await prisma.customerNote.createMany({ data: notes });

  const refundBookings = bookings.filter(
    (booking, index) =>
      booking.status === 'CANCELLED' &&
      booking.paymentOption === 'PAY_NOW' &&
      index % 7 === 0,
  );
  for (const booking of refundBookings) {
    const payment = await prisma.payment.findFirst({
      where: { bookingId: booking.id },
    });
    if (
      payment &&
      !(await prisma.refund.count({ where: { paymentId: payment.id } }))
    )
      await prisma.$transaction(async (tx) => {
        await tx.refund.create({
          data: {
            paymentId: payment.id,
            amountVnd: payment.amountVnd,
            method: 'CASH',
            reason: 'Hoàn toàn bộ vì khách hủy trước buổi chụp (demo).',
            status: 'COMPLETED',
            completedAt: new Date(booking.startAt.getTime() - 2 * DAY),
            recordedById: admin.id,
          },
        });
        await tx.shootBooking.update({
          where: { id: booking.id },
          data: {
            cancellationRefundPercent: 100,
            cancellationRefundVnd: payment.amountVnd,
            cancellationFeeVnd: 0,
          },
        });
      });
  }
  const paidForInvoice = bookings
    .filter(
      (booking, index) => booking.status === 'COMPLETED' && index % 4 === 0,
    )
    .slice(0, preset === 'small' ? 8 : 100);
  for (const booking of paidForInvoice) {
    if (await prisma.invoice.count({ where: { bookingId: booking.id } }))
      continue;
    const payment = await prisma.payment.findFirst({
      where: { bookingId: booking.id, status: 'SUCCEEDED' },
    });
    if (!payment) continue;
    await prisma.invoice.create({
      data: {
        bookingId: booking.id,
        customerName: booking.customerName,
        customerEmail: booking.customerEmail,
        customerPhone: booking.customerPhone,
        studioName: 'Lumora',
        studioAddress: 'Quận 3, TP. Hồ Chí Minh',
        items: [
          {
            name: booking.packageNameSnapshot ?? 'Gói chụp',
            amountVnd: booking.basePriceSnapshotVnd,
          },
          ...booking.addOns.map((item) => ({
            name: item.nameSnapshot,
            amountVnd: item.priceSnapshotVnd,
          })),
        ],
        totalVnd: booking.priceSnapshotVnd!,
        receivedAtIssueVnd: payment.receivedVnd,
        issuedById: admin.id,
        issuedAt: new Date(booking.endAt.getTime() + 2 * DAY),
      },
    });
  }
  for (const [index, booking] of bookings
    .filter((_, index) => index % 39 === 0)
    .slice(0, preset === 'small' ? 4 : 20)
    .entries()) {
    const code = `DEMO-${String(index + 1).padStart(4, '0')}`;
    if (await prisma.supportTicket.count({ where: { code } })) continue;
    await prisma.supportTicket.create({
      data: {
        code,
        customerId: booking.customerId!,
        bookingId: booking.id,
        subject: supportSubjects[index % supportSubjects.length],
        category: 'BOOKING',
        status: index % 3 === 0 ? 'OPEN' : 'RESOLVED',
        createdAt: booking.createdAt,
        messages: {
          create: [
            {
              authorId: booking.customerId!,
              body: 'Chào Lumora, mình cần hỗ trợ thêm về lịch chụp này.',
              createdAt: booking.createdAt,
            },
            {
              authorId: admin.id,
              body: 'Lumora đã nhận được yêu cầu và sẽ hỗ trợ bạn ngay nhé.',
              createdAt: new Date(booking.createdAt.getTime() + 3_600_000),
            },
          ],
        },
        events: {
          create: [
            {
              actorId: booking.customerId!,
              action: 'CREATED',
              createdAt: booking.createdAt,
            },
            ...(index % 3 === 0
              ? []
              : [
                  {
                    actorId: admin.id,
                    action: 'STATUS_CHANGED',
                    detail: 'OPEN → RESOLVED',
                    createdAt: new Date(booking.createdAt.getTime() + DAY),
                  },
                ]),
          ],
        },
      },
    });
  }
  if (
    !(await prisma.bookingRescheduleRequest.count({
      where: { booking: { code: { startsWith: 'LM-DEMO-' } } },
    }))
  ) {
    const candidates = bookings
      .filter(
        (booking) =>
          booking.startAt.getTime() > Date.now() + 4 * DAY &&
          ['CONFIRMED', 'ASSIGNED'].includes(booking.status),
      )
      .slice(0, preset === 'small' ? 2 : 6);
    for (const booking of candidates) {
      await prisma.$transaction(async (tx) => {
        await tx.bookingRescheduleRequest.create({
          data: {
            bookingId: booking.id,
            previousStatus: booking.status,
            requestedStartAt: new Date(booking.startAt.getTime() + 7 * DAY),
            requestedEndAt: new Date(booking.endAt.getTime() + 7 * DAY),
            reason:
              'Khách có lịch gia đình vào ngày đã đặt, mong chuyển sang tuần sau.',
            status: 'PENDING',
          },
        });
        await tx.shootBooking.update({
          where: { id: booking.id },
          data: { status: 'RESCHEDULE_REQUESTED' },
        });
        await tx.shootStatusHistory.create({
          data: {
            bookingId: booking.id,
            actorId: booking.customerId,
            fromStatus: booking.status,
            toStatus: 'RESCHEDULE_REQUESTED',
            reason: 'Khách yêu cầu đổi lịch.',
          },
        });
      });
    }
  }
  console.log(
    `Liên quan: ${payments.length} payment mới, ${reviews.length} review mới, ${notifications.length} thông báo mới.`,
  );
}

async function seedPhotos() {
  const limit = preset === 'small' ? 20 : 330;
  const selected = {
    id: true,
    code: true,
    photographer: { select: { userId: true } },
    package: { select: { category: { select: { slug: true } } } },
    status: true,
  } as const;
  const delivered = await prisma.shootBooking.findMany({
    where: {
      code: { startsWith: 'LM-DEMO-' },
      status: { in: ['COMPLETED', 'DELIVERED'] },
    },
    orderBy: { code: 'asc' },
    take: limit,
    select: selected,
  });
  const editing = await prisma.shootBooking.findMany({
    where: { code: { startsWith: 'LM-DEMO-' }, status: 'EDITING' },
    orderBy: { code: 'asc' },
    take: preset === 'small' ? 5 : 70,
    select: selected,
  });
  const bookings = [...delivered, ...editing];
  const pools: Record<string, string[]> = {
    cuoi: [
      'ai-couple-golden.jpg',
      'web-couple-park.jpg',
      'ai-wedding-reception.jpg',
      'couple.jpg',
    ],
    'ky-yeu': [
      'ai-studio-bts.jpg',
      'web-studio-shoot.jpg',
      'web-family-five.jpg',
    ],
    'gia-dinh': [
      'ai-family-warm.jpg',
      'web-family-playful.jpg',
      'web-family-five.jpg',
      'ai-child-play.jpg',
    ],
    'me-va-be': [
      'ai-maternity-ivory.jpg',
      'ai-child-play.jpg',
      'ai-family-warm.jpg',
    ],
    'san-pham': ['ai-brand-founder.jpg', 'corporate.jpg', 'ai-studio-bts.jpg'],
    'su-kien': [
      'ai-wedding-reception.jpg',
      'web-studio-shoot.jpg',
      'ai-studio-bts.jpg',
    ],
    'chan-dung': [
      'ai-portrait-ivory.jpg',
      'web-portrait-monochrome.jpg',
      'editorial.jpg',
    ],
    'anh-the': [
      'ai-portrait-ivory.jpg',
      'corporate.jpg',
      'web-portrait-monochrome.jpg',
    ],
  };
  // Ảnh của đơn đã có trên R2 (bucket dùng chung với local) thì bỏ qua; chưa
  // có thì sao chép phía server từ một bản nguồn, không tải lại từ máy chạy
  // seed. Trước đây ~730 ảnh (~250 MB) bị tải lần lượt làm VPS bị đơ.
  const sizes = new Map<string, number>();
  const sourceKey = (name: string) => `shoots/demo-seed/_assets/${name}`;
  async function sourceSize(name: string) {
    if (!sizes.has(name))
      sizes.set(name, await ensureAsset(sourceKey(name), name));
    return sizes.get(name)!;
  }
  let created = 0;
  for (const [bookingIndex, booking] of bookings.entries()) {
    const pool =
      pools[booking.package?.category.slug ?? 'chan-dung'] ??
      pools['chan-dung'];
    for (
      let index = 0;
      index < (booking.status === 'EDITING' ? 1 : 2);
      index++
    ) {
      const name = pool[(bookingIndex + index) % pool.length];
      const objectKey = `shoots/demo-seed/${booking.code}/${index}-${name}`;
      if (await prisma.shootPhoto.count({ where: { objectKey } })) continue;
      let sizeBytes = await objectSize(objectKey);
      if (sizeBytes === undefined) {
        sizeBytes = await sourceSize(name);
        await storage.send(
          new CopyObjectCommand({
            Bucket: bucket,
            Key: objectKey,
            CopySource: `${bucket}/${sourceKey(name)}`,
          }),
        );
      }
      await prisma.shootPhoto.create({
        data: {
          bookingId: booking.id,
          uploaderUserId: booking.photographer.userId,
          objectKey,
          originalName: name,
          contentType: 'image/jpeg',
          sizeBytes,
          kind: index === 0 ? 'PREVIEW' : 'FINAL',
          status: 'READY',
          selected: index === 0,
          uploadExpiresAt: new Date(),
        },
      });
      created++;
    }
    if (created > 0 && created % 50 === 0)
      console.log(`Ảnh: ${created} ảnh mới.`);
  }
  console.log(`Ảnh giao khách: ${created} ảnh mới.`);
}

async function seedTimeBlocks(people: People) {
  const today = localDate(dateKey(new Date()), 0);
  for (const person of people.photographers.filter((item) =>
    item.user.email.endsWith('@studio.demo'),
  )) {
    const existing = await prisma.photographerTimeBlock.count({
      where: { photographerId: person.id, reason: 'Demo · nghỉ phép' },
    });
    if (existing >= 2) continue;
    let created = existing;
    for (let offset = 14; offset <= 60 && created < 2; offset++) {
      const day = new Date(today.getTime() + offset * DAY);
      const weekday = new Date(day.getTime() + 7 * 60 * MINUTE).getUTCDay();
      if (weekday === 0) continue;
      const startAt = localDate(dateKey(day), 9 * 60);
      const endAt = localDate(dateKey(day), 18 * 60);
      const busy = await prisma.shootBooking.count({
        where: {
          photographerId: person.id,
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
      });
      const blocked = await prisma.photographerTimeBlock.count({
        where: {
          photographerId: person.id,
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
      });
      if (busy || blocked) continue;
      await prisma.photographerTimeBlock.create({
        data: {
          photographerId: person.id,
          kind: 'DAY_OFF',
          startAt,
          endAt,
          reason: 'Demo · nghỉ phép',
        },
      });
      created++;
    }
  }
}

async function main() {
  await ensureBucket();
  if (fresh) await clearDemoBookings();
  const packages = await seedCatalog();
  const people = await seedPeople();
  await seedContent(people);
  const plans = await planBookings(packages, people);
  if (plans.length) await seedBookings(plans, people);
  await seedRelated(people);
  await seedPhotos();
  await seedTimeBlocks(people);
  console.log(
    `Hoàn tất seed ${preset}: ${await prisma.shootBooking.count({ where: { code: { startsWith: 'LM-DEMO-' } } })} booking demo.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    storage.destroy();
  });
