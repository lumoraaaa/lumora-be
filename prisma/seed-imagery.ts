import 'dotenv/config';
import { readFile, copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { z } from 'zod';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client.js';
import { pageSnapshotSchema } from '../src/modules/website/website.schema.js';

const root = new URL('../../tools/fetch_images/', import.meta.url);
const frontend = new URL('../../frontend/', import.meta.url);
const imageSchema = z.object({
  id: z.string(),
  source_id: z.string(),
  category: z.string(),
  album_id: z.string(),
  source_page_url: z.url(),
  source_album_url: z.url(),
  author: z.string(),
  license: z.string(),
  license_url: z.url(),
  alt: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  quality_score: z.number(),
  content_hash: z.string(),
  variants: z.object({
    thumbnail: z.string(),
    medium: z.string(),
    large: z.string(),
  }),
});
type ImageRow = z.infer<typeof imageSchema>;
const selectionSchema = z.object({
  version: z.literal(1),
  albums: z.array(
    z.object({
      source_id: z.string(),
      slug: z.string(),
      title: z.string(),
      description: z.string(),
      cover_id: z.string(),
      image_ids: z.array(z.string()),
      previous_title: z.string().optional(),
      previous_description: z.string().optional(),
    }),
  ),
  cover_images: z.array(z.string()).default([]),
  package_covers: z.record(z.string(), z.string()),
  booking_albums: z
    .array(
      z.object({
        source_id: z.string(),
        package_slug: z.string(),
        booking_code: z.string(),
      }),
    )
    .default([]),
  replace_if: z.record(z.string(), z.string()).optional(),
  homepage_hero: z.string(),
});

const apply = process.argv.includes('--apply');
const verify = process.argv.includes('--verify');
const publicOnly = process.argv.includes('--public-only');
if (publicOnly && !apply) throw new Error('--public-only cần --apply.');
if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
  throw new Error('Image seed chỉ chạy với NODE_ENV=development hoặc test.');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Thiếu DATABASE_URL.');
const database = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
  database.pathname !== '/lumora'
)
  throw new Error(
    'Image seed chỉ được kết nối database lumora trên máy local.',
  );
const endpointValue = process.env.STORAGE_S3_ENDPOINT;
const bucket = process.env.STORAGE_S3_BUCKET;
const accessKeyId = process.env.STORAGE_S3_ACCESS_KEY;
const secretAccessKey = process.env.STORAGE_S3_SECRET_KEY;
if (!endpointValue || !bucket || !accessKeyId || !secretAccessKey)
  throw new Error(
    'Thiếu cấu hình STORAGE_S3_ENDPOINT/BUCKET/ACCESS_KEY/SECRET_KEY.',
  );
const endpoint = new URL(endpointValue);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) &&
  !(
    endpoint.protocol === 'https:' &&
    endpoint.hostname.endsWith('.r2.cloudflarestorage.com')
  )
)
  throw new Error('Image seed chỉ hỗ trợ S3 local hoặc Cloudflare R2.');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});
const storage = new S3Client({
  endpoint: endpoint.toString(),
  region: process.env.STORAGE_S3_REGION ?? 'auto',
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});
const keyFor = (slug: string, id: string, variant: string) =>
  `portfolio/demo-imagery/${slug}/${id}/${variant}.webp`;
const bookingKeyFor = (code: string, id: string) =>
  `shoots/demo-imagery/${code}/${id}.webp`;

async function readJson(url: URL): Promise<unknown> {
  return JSON.parse(await readFile(url, 'utf8')) as unknown;
}

async function upload(key: string, bytes: Buffer, hash: string) {
  try {
    const head = await storage.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (
      head.ContentLength === bytes.length &&
      head.Metadata?.['source-sha256'] === hash
    )
      return;
    throw new Error(`Object đã tồn tại với nội dung khác: ${key}`);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      (!['NotFound', 'NoSuchKey'].includes(error.name) &&
        !(
          typeof error === 'object' &&
          error !== null &&
          '$metadata' in error &&
          (error.$metadata as { httpStatusCode?: number }).httpStatusCode ===
            404
        ))
    )
      throw error;
  }
  await storage.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: 'image/webp',
      ContentLength: bytes.length,
      CacheControl: 'public, max-age=31536000, immutable',
      Metadata: { 'source-sha256': hash },
    }),
  );
}

function replaceImageRefs(
  value: unknown,
  mapping: Record<string, string>,
): unknown {
  if (typeof value === 'string') return mapping[value] ?? value;
  if (Array.isArray(value))
    return value.map((item) => replaceImageRefs(item, mapping));
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        replaceImageRefs(item, mapping),
      ]),
    );
  return value;
}

async function main() {
  const manifest = z
    .object({ images: z.array(imageSchema) })
    .parse(await readJson(new URL('data/manifest.json', root)));
  const selection = selectionSchema.parse(
    await readJson(new URL('selection.json', root)),
  );
  const images = new Map(manifest.images.map((item) => [item.id, item]));
  const selectedIds = new Set(
    [...selection.albums.flatMap((album) => album.image_ids), ...selection.cover_images],
  );
  for (const id of selection.cover_images) {
    const image = images.get(id);
    if (!image || !image.license_url)
      throw new Error(`Thiếu ảnh bìa hoặc thông tin quyền sử dụng: ${id}`);
  }
  for (const album of selection.albums) {
    if (!album.image_ids.includes(album.cover_id))
      throw new Error(`Ảnh cover không thuộc album ${album.slug}`);
    for (const id of album.image_ids) {
      const image = images.get(id);
      if (!image || image.source_id !== album.source_id || !image.license_url)
        throw new Error(
          `Thiếu ảnh hoặc thông tin bản quyền: ${album.slug}/${id}`,
        );
    }
  }
  for (const id of Object.values(selection.package_covers))
    if (!selectedIds.has(id))
      throw new Error(`Package cover ngoài selection: ${id}`);
  for (const sample of selection.booking_albums)
    if (
      !sample.booking_code.startsWith('LM-DEMO-') ||
      !selection.albums.some((album) => album.source_id === sample.source_id)
    )
      throw new Error(`Booking album không hợp lệ: ${sample.booking_code}`);
  if (!apply && !verify) {
    console.info(
      `Dry-run: ${selection.albums.length} portfolio, ${selectedIds.size} ảnh, ${selection.booking_albums.length} album khách hàng, ${Object.keys(selection.package_covers).length} cover gói. Dùng --apply để ghi.`,
    );
    return;
  }
  if (verify) {
    const packages = await prisma.servicePackage.findMany({
      where: { status: 'PUBLISHED' },
      select: { slug: true, coverImageUrl: true },
    });
    const uncovered = packages.filter((item) => !item.coverImageUrl);
    if (uncovered.length)
      throw new Error(`Gói chụp chưa có ảnh: ${uncovered.map((item) => item.slug).join(', ')}`);
    console.info(`OK ${packages.length} gói chụp đã xuất bản có ảnh bìa`);
    for (const album of selection.albums) {
      const row = await prisma.portfolio.findUnique({
        where: { slug: album.slug },
        include: { photos: true },
      });
      if (
        !row ||
        row.photos.length !== album.image_ids.length ||
        row.status !== 'APPROVED'
      )
        throw new Error(`Portfolio chưa đủ dữ liệu: ${album.slug}`);
      const cover = row.photos.find((photo) => photo.id === row.coverPhotoId);
      if (cover?.objectKey !== keyFor(album.slug, album.cover_id, 'medium'))
        throw new Error(`Ảnh cover không khớp: ${album.slug}`);
      for (const id of album.image_ids) {
        const image = images.get(id)!;
        const photo = row.photos.find(
          (item) => item.objectKey === keyFor(album.slug, id, 'medium'),
        );
        if (!photo || photo.status !== 'READY')
          throw new Error(`Thiếu bản ghi ảnh: ${album.slug}/${id}`);
        for (const variant of ['thumbnail', 'medium', 'large'] as const) {
          const key = keyFor(album.slug, id, variant);
          const expected = await stat(new URL(image.variants[variant], root));
          const head = await storage.send(
            new HeadObjectCommand({ Bucket: bucket, Key: key }),
          );
          if (
            head.ContentLength !== expected.size ||
            head.ContentType !== 'image/webp'
          )
            throw new Error(`Ảnh R2 không khớp: ${key}`);
          if (variant === 'medium' && photo.sizeBytes !== expected.size)
            throw new Error(`Dung lượng DB không khớp: ${key}`);
        }
      }
      console.info(`OK ${album.slug}: ${row.photos.length} ảnh`);
    }
    for (const id of new Set([
      ...Object.values(selection.package_covers),
      selection.albums[1].cover_id,
    ]))
      await stat(new URL(`public/demo/curated/${id}.webp`, frontend));
    for (const sample of selection.booking_albums) {
      const album = selection.albums.find(
        (item) => item.source_id === sample.source_id,
      )!;
      const booking = await prisma.shootBooking.findUnique({
        where: { code: sample.booking_code },
        include: { photos: true },
      });
      if (!booking) continue;
      const seeded = booking.photos.filter((photo) =>
        photo.objectKey.startsWith(
          `shoots/demo-imagery/${sample.booking_code}/`,
        ),
      );
      if (!seeded.length) {
        console.info(`Chưa có album demo: ${sample.booking_code}`);
        continue;
      }
      if (seeded.length !== album.image_ids.length)
        throw new Error(`Album khách chưa đủ ảnh: ${sample.booking_code}`);
      for (const id of album.image_ids) {
        const photo = seeded.find(
          (item) => item.objectKey === bookingKeyFor(sample.booking_code, id),
        );
        if (!photo || photo.status !== 'READY' || photo.kind !== 'FINAL')
          throw new Error(`Thiếu ảnh khách hàng: ${sample.booking_code}/${id}`);
        const expected = await stat(
          new URL(images.get(id)!.variants.medium, root),
        );
        const head = await storage.send(
          new HeadObjectCommand({ Bucket: bucket, Key: photo.objectKey }),
        );
        if (
          head.ContentLength !== expected.size ||
          photo.sizeBytes !== expected.size
        )
          throw new Error(
            `Ảnh khách hàng không khớp: ${sample.booking_code}/${id}`,
          );
      }
      console.info(
        `OK album khách ${sample.booking_code}: ${seeded.length} ảnh`,
      );
    }
    return;
  }

  const uploader = await prisma.user.findFirst({
    where: { role: 'ADMIN', status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!uploader)
    throw new Error(
      'Cần một tài khoản Admin đã tồn tại để ghi tác giả upload.',
    );
  const staticDir = new URL('public/demo/curated/', frontend);
  await mkdir(staticDir, { recursive: true });
  const publicIds = new Set(Object.values(selection.package_covers));
  publicIds.add(selection.albums[1]?.cover_id ?? '');
  for (const id of publicIds) {
    if (!id) continue;
    const image = images.get(id);
    if (!image) throw new Error(`Thiếu ảnh public ${id}`);
    await copyFile(
      new URL(image.variants.medium, root),
      new URL(`${id}.webp`, staticDir),
    );
  }
  const credits = [...selectedIds].map((id) => {
    const image = images.get(id)!;
    return {
      id,
      category: image.category,
      album: image.album_id,
      author: image.author,
      source: image.source_page_url,
      license: image.license,
      licenseUrl: image.license_url,
      modified: 'Chuyển sang WebP và thay đổi kích thước',
    };
  });
  await writeFile(
    new URL('lib/curated-photo-credits.json', frontend),
    JSON.stringify(credits, null, 2) + '\n',
  );

  for (const album of publicOnly ? [] : selection.albums) {
    const existing = await prisma.portfolio.findUnique({
      where: { slug: album.slug },
      select: { id: true },
    });
    if (existing) {
      if (album.previous_title)
        await prisma.portfolio.updateMany({
          where: { id: existing.id, title: album.previous_title },
          data: { title: album.title },
        });
      if (album.previous_description)
        await prisma.portfolio.updateMany({
          where: { id: existing.id, description: album.previous_description },
          data: { description: album.description },
        });
      console.info(`Giữ nguyên ảnh album đã có: ${album.slug}`);
      continue;
    }
    const files: { image: ImageRow; medium: Buffer }[] = [];
    for (const id of album.image_ids) {
      const image = images.get(id)!;
      let medium = Buffer.alloc(0);
      for (const variant of ['thumbnail', 'medium', 'large'] as const) {
        const bytes = await readFile(new URL(image.variants[variant], root));
        await upload(
          keyFor(album.slug, id, variant),
          bytes,
          image.content_hash,
        );
        if (variant === 'medium') medium = bytes;
      }
      files.push({ image, medium });
    }
    await prisma.$transaction(
      async (tx) => {
        const portfolio = await tx.portfolio.create({
          data: {
            slug: album.slug,
            title: album.title,
            description: album.description,
            status: 'APPROVED',
            sortOrder: 1,
            reviewedAt: new Date(),
            reviewedById: uploader.id,
          },
        });
        let coverPhotoId: string | undefined;
        for (const [index, { image, medium }] of files.entries()) {
          const photo = await tx.portfolioPhoto.create({
            data: {
              portfolioId: portfolio.id,
              uploaderUserId: uploader.id,
              objectKey: keyFor(album.slug, image.id, 'medium'),
              originalName: `${image.id}.webp`,
              contentType: 'image/webp',
              sizeBytes: medium.length,
              width: image.width,
              height: image.height,
              alt: image.alt,
              sortOrder: index,
              status: 'READY',
              uploadExpiresAt: new Date(),
            },
          });
          if (image.id === album.cover_id) coverPhotoId = photo.id;
        }
        await tx.portfolio.update({
          where: { id: portfolio.id },
          data: { coverPhotoId },
        });
      },
      { timeout: 120_000 },
    );
    console.info(`Đã tạo ${album.slug}: ${files.length} ảnh`);
  }
  for (const sample of publicOnly ? [] : selection.booking_albums) {
    const album = selection.albums.find(
      (item) => item.source_id === sample.source_id,
    )!;
    const booking = await prisma.shootBooking.findUnique({
      where: { code: sample.booking_code },
      include: {
        photos: { select: { id: true } },
        package: { select: { slug: true } },
      },
    });
    if (
      !booking ||
      booking.status !== 'COMPLETED' ||
      !booking.deliveredAt ||
      !booking.customerId ||
      booking.package?.slug !== sample.package_slug
    ) {
      console.info(`Bỏ qua booking chưa đủ điều kiện: ${sample.booking_code}`);
      continue;
    }
    if (booking.photos.length) {
      console.info(`Giữ nguyên ảnh booking đã có: ${sample.booking_code}`);
      continue;
    }
    const files: { image: ImageRow; sizeBytes: number }[] = [];
    for (const id of album.image_ids) {
      const image = images.get(id)!;
      const bytes = await readFile(new URL(image.variants.medium, root));
      await upload(
        bookingKeyFor(sample.booking_code, id),
        bytes,
        image.content_hash,
      );
      files.push({ image, sizeBytes: bytes.length });
    }
    await prisma.$transaction(
      async (tx) => {
        const stillEmpty = await tx.shootPhoto.count({
          where: { bookingId: booking.id },
        });
        if (stillEmpty) return;
        await tx.shootPhoto.createMany({
          data: files.map(({ image, sizeBytes }) => ({
            bookingId: booking.id,
            uploaderUserId: uploader.id,
            objectKey: bookingKeyFor(sample.booking_code, image.id),
            originalName: `demo-imagery-${image.id}.webp`,
            contentType: 'image/webp',
            sizeBytes,
            kind: 'FINAL',
            status: 'READY',
            uploadExpiresAt: new Date(),
          })),
        });
      },
      { timeout: 120_000 },
    );
    console.info(
      `Đã thêm album khách ${sample.booking_code}: ${files.length} ảnh`,
    );
  }
  for (const [slug, id] of Object.entries(selection.package_covers)) {
    const previous = selection.replace_if?.[slug];
    const result = await prisma.servicePackage.updateMany({
      where: {
        slug,
        OR: [
          { coverImageUrl: null },
          ...(previous ? [{ coverImageUrl: previous }] : []),
        ],
      },
      data: { coverImageUrl: `/demo/curated/${id}.webp` },
    });
    console.info(
      `${slug}: ${result.count ? 'đã thêm ảnh cover' : 'giữ nguyên ảnh cover'}`,
    );
  }
  const page = await prisma.websitePage.findUnique({ where: { slug: 'home' } });
  if (page && page.draftVersion === 1 && page.publishedVersion === 1) {
    const original = pageSnapshotSchema.safeParse(page.published);
    const hero = original.success
      ? original.data.sections.find((section) => section.type === 'hero')
      : undefined;
    if (hero?.config.backgroundImage === '/demo/ai-studio-bts.jpg') {
      const mapping: Record<string, string> = {
        '/demo/ai-studio-bts.jpg': selection.homepage_hero,
        '/demo/ai-family-warm.jpg': '/demo/web-family-playful.jpg',
        '/demo/ai-maternity-ivory.jpg': `/demo/curated/${selection.albums[1].cover_id}.webp`,
        '/demo/ai-couple-golden.jpg': `/demo/curated/${selection.albums[0].cover_id}.webp`,
        '/demo/ai-child-play.jpg': '/demo/web-family-five.jpg',
      };
      const snapshot = pageSnapshotSchema.parse(
        replaceImageRefs(original.data, mapping),
      );
      await prisma.$transaction(async (tx) => {
        const changed = await tx.websitePage.updateMany({
          where: { slug: 'home', draftVersion: 1, publishedVersion: 1 },
          data: {
            draft: snapshot as unknown as Prisma.InputJsonValue,
            published: snapshot as unknown as Prisma.InputJsonValue,
            draftVersion: 2,
            publishedVersion: 2,
          },
        });
        if (changed.count)
          await tx.websitePageRevision.create({
            data: {
              pageSlug: 'home',
              version: 2,
              snapshot: snapshot as unknown as Prisma.InputJsonValue,
              note: 'Thay ảnh minh họa mặc định bằng ảnh thật có ghi nguồn',
              publishedBy: null,
            },
          });
      });
      console.info('Đã cập nhật ảnh mặc định của trang chủ.');
    }
  }
}

try {
  await main();
} finally {
  await prisma.$disconnect();
  storage.destroy();
}
