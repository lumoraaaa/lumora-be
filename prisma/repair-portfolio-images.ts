import 'dotenv/config';
import { readFile, readdir } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { PrismaClient } from '../src/generated/prisma/client.js';

const apply = process.argv.includes('--apply');
if (!apply && !process.argv.includes('--verify'))
  throw new Error('Chọn --verify hoặc --apply.');
if (!['development', 'test'].includes(process.env.NODE_ENV ?? ''))
  throw new Error('Chỉ kiểm tra/khôi phục ảnh ở môi trường development/test.');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Thiếu DATABASE_URL.');
const database = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
  database.pathname !== '/lumora'
)
  throw new Error('Chỉ được kết nối database lumora trên máy local.');

const endpointValue = process.env.STORAGE_S3_ENDPOINT;
const bucket = process.env.STORAGE_S3_BUCKET;
const accessKeyId = process.env.STORAGE_S3_ACCESS_KEY;
const secretAccessKey = process.env.STORAGE_S3_SECRET_KEY;
if (!endpointValue || !bucket || !accessKeyId || !secretAccessKey)
  throw new Error('Thiếu cấu hình S3/R2.');
const endpoint = new URL(endpointValue);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) &&
  !(
    endpoint.protocol === 'https:' &&
    endpoint.hostname.endsWith('.r2.cloudflarestorage.com')
  )
)
  throw new Error('Chỉ hỗ trợ S3 local hoặc Cloudflare R2.');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});
const storage = new S3Client({
  endpoint: endpoint.toString(),
  region: process.env.STORAGE_S3_REGION ?? 'auto',
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});

function isMissing(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (['NotFound', 'NoSuchKey'].includes(error.name)) return true;
  return (
    '$metadata' in error &&
    (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404
  );
}

async function main() {
  const assetNames = new Set(
    await readdir(new URL('./seed-assets/', import.meta.url)),
  );
  const photos = await prisma.portfolioPhoto.findMany({
    where: {
      OR: [
        { objectKey: { startsWith: 'portfolio/seed/demo-' } },
        { objectKey: { startsWith: 'portfolio/demo-staff/demo-' } },
      ],
    },
    select: { objectKey: true },
    orderBy: { objectKey: 'asc' },
  });
  let present = 0;
  let missing = 0;
  let restored = 0;
  for (const { objectKey } of photos) {
    const match =
      /^portfolio\/(?:seed|demo-staff)\/demo-[a-z0-9-]+\/([a-z0-9-]+\.jpg)$/.exec(
        objectKey,
      );
    if (!match || !assetNames.has(match[1]))
      throw new Error(`Không có asset local tương ứng: ${objectKey}`);
    try {
      await storage.send(
        new HeadObjectCommand({ Bucket: bucket, Key: objectKey }),
      );
      present++;
      continue;
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    missing++;
    if (!apply) continue;
    const bytes = await readFile(
      new URL(`./seed-assets/${match[1]}`, import.meta.url),
    );
    await storage.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: bytes,
        ContentType: 'image/jpeg',
        ContentLength: bytes.length,
      }),
    );
    await storage.send(
      new HeadObjectCommand({ Bucket: bucket, Key: objectKey }),
    );
    restored++;
  }
  console.info(
    `Ảnh portfolio demo: ${photos.length} bản ghi, ${present} đã có, ${missing} thiếu, ${restored} đã khôi phục.`,
  );
  if (!apply && missing) process.exitCode = 1;
}

try {
  await main();
} finally {
  storage.destroy();
  await prisma.$disconnect();
}
