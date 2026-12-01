import 'dotenv/config';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Thiếu DATABASE_URL.');
const url = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
  url.pathname !== '/lumora'
)
  throw new Error('Chỉ xác minh database lumora trên máy local.');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});
const storageEndpoint = new URL(
  process.env.STORAGE_S3_ENDPOINT ?? 'http://localhost:9000',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(storageEndpoint.hostname))
  throw new Error('Chỉ xác minh S3 trên máy local.');
const storage = new S3Client({
  endpoint: storageEndpoint.toString(),
  region: process.env.STORAGE_S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.STORAGE_S3_ACCESS_KEY ?? 'lumora_local',
    secretAccessKey: process.env.STORAGE_S3_SECRET_KEY ?? 'lumora_local_secret',
  },
});
const bucket = process.env.STORAGE_S3_BUCKET ?? 'lumora-portfolio';

async function main() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename
  `;
  console.log('Số bản ghi theo bảng:');
  for (const { tablename } of tables) {
    const quoted = tablename.replaceAll('"', '""');
    const [row] = await prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT COUNT(*)::bigint AS count FROM "${quoted}"`,
    );
    console.log(`  ${tablename}: ${row.count}`);
  }
  const invalidForeignKeys = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM pg_constraint WHERE contype = 'f' AND NOT convalidated
  `;
  const foreignKeys = await prisma.$queryRaw<
    {
      source_table: string;
      target_table: string;
      source_columns: string[];
      target_columns: string[];
    }[]
  >`
    SELECT
      quote_ident(sn.nspname) || '.' || quote_ident(sr.relname) AS source_table,
      quote_ident(tn.nspname) || '.' || quote_ident(tr.relname) AS target_table,
      array_agg(quote_ident(sa.attname) ORDER BY fk.ordinality) AS source_columns,
      array_agg(quote_ident(ta.attname) ORDER BY fk.ordinality) AS target_columns
    FROM pg_constraint c
    JOIN pg_class sr ON sr.oid = c.conrelid
    JOIN pg_namespace sn ON sn.oid = sr.relnamespace
    JOIN pg_class tr ON tr.oid = c.confrelid
    JOIN pg_namespace tn ON tn.oid = tr.relnamespace
    JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS fk(attnum, ordinality) ON true
    JOIN pg_attribute sa ON sa.attrelid = sr.oid AND sa.attnum = fk.attnum
    JOIN pg_attribute ta ON ta.attrelid = tr.oid AND ta.attnum = c.confkey[fk.ordinality::int]
    WHERE c.contype = 'f' AND sn.nspname = 'public'
    GROUP BY sn.nspname, sr.relname, tn.nspname, tr.relname, c.oid
  `;
  let orphanForeignKeys = 0;
  for (const fk of foreignKeys) {
    const present = fk.source_columns
      .map((column) => `s.${column} IS NOT NULL`)
      .join(' AND ');
    const matched = fk.source_columns
      .map((column, index) => `t.${fk.target_columns[index]} = s.${column}`)
      .join(' AND ');
    const [row] = await prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT COUNT(*)::bigint AS count FROM ${fk.source_table} s WHERE ${present} AND NOT EXISTS (SELECT 1 FROM ${fk.target_table} t WHERE ${matched})`,
    );
    orphanForeignKeys += Number(row.count);
  }
  const duplicateSlots = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "ShootBooking" a JOIN "ShootBooking" b
      ON a.id < b.id AND a."photographerId" = b."photographerId"
      AND a."startAt" < b."endAt" AND a."endAt" > b."startAt"
    WHERE a.code LIKE 'LM-DEMO-%' OR b.code LIKE 'LM-DEMO-%'
  `;
  const wrongQuotes = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM "ShootBooking" b
    WHERE b.code LIKE 'LM-DEMO-%' AND b."priceSnapshotVnd" <> COALESCE(b."basePriceSnapshotVnd", 0)
      + COALESCE((SELECT SUM(a."priceSnapshotVnd") FROM "BookingAddOn" a WHERE a."bookingId" = b.id), 0)
  `;
  const wrongPayments = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM "Payment" p JOIN "ShootBooking" b ON b.id = p."bookingId"
    WHERE b.code LIKE 'LM-DEMO-%' AND (p."amountVnd" <> b."priceSnapshotVnd" OR p."receivedVnd" <> p."amountVnd")
  `;
  const wrongReviews = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM "BookingReview" r JOIN "ShootBooking" b ON b.id = r."bookingId"
    WHERE b.code LIKE 'LM-DEMO-%' AND (b.status <> 'COMPLETED' OR r."customerId" <> b."customerId")
  `;
  const wrongInvoices = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM "Invoice" i JOIN "ShootBooking" b ON b.id = i."bookingId"
    WHERE b.code LIKE 'LM-DEMO-%' AND (i."totalVnd" <> b."priceSnapshotVnd" OR i."receivedAtIssueVnd" < i."totalVnd")
  `;
  const wrongRefunds = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM "Refund" r
    JOIN "Payment" p ON p.id = r."paymentId"
    JOIN "ShootBooking" b ON b.id = p."bookingId"
    WHERE b.code LIKE 'LM-DEMO-%' AND
      (r."amountVnd" <> b."cancellationRefundVnd" OR r."amountVnd" > p."receivedVnd")
  `;
  const statuses = await prisma.$queryRaw<{ status: string; count: bigint }[]>`
    SELECT status::text, COUNT(*)::bigint AS count FROM "ShootBooking"
    WHERE code LIKE 'LM-DEMO-%' AND "startAt" < NOW()
    GROUP BY status ORDER BY status
  `;
  const weekdays = await prisma.$queryRaw<{ weekday: number; count: bigint }[]>`
    SELECT EXTRACT(DOW FROM "startAt" + interval '7 hours')::int AS weekday, COUNT(*)::bigint AS count
    FROM "ShootBooking" WHERE code LIKE 'LM-DEMO-%' GROUP BY 1 ORDER BY 1
  `;
  const byWeekday = new Map(
    weekdays.map((row) => [row.weekday, Number(row.count)]),
  );
  const weekdayAverage =
    [1, 2, 3, 4, 5].reduce((sum, day) => sum + (byWeekday.get(day) ?? 0), 0) /
    5;
  const saturdayMultiplier = weekdayAverage
    ? (byWeekday.get(6) ?? 0) / weekdayAverage
    : 0;
  const photoKeys = await prisma.shootPhoto.findMany({
    where: { objectKey: { startsWith: 'shoots/demo-seed/' } },
    select: { objectKey: true },
    orderBy: { objectKey: 'asc' },
  });
  let missingSampledPhotoObjects = 0;
  const stride = Math.max(1, Math.ceil(photoKeys.length / 20));
  for (let index = 0; index < photoKeys.length; index += stride) {
    try {
      await storage.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: photoKeys[index].objectKey,
        }),
      );
    } catch {
      missingSampledPhotoObjects++;
    }
  }
  const issueCounts = {
    unvalidatedForeignKeys: Number(invalidForeignKeys[0].count),
    orphanForeignKeys,
    overlappingDemoSlots: Number(duplicateSlots[0].count),
    wrongBookingTotals: Number(wrongQuotes[0].count),
    wrongPaymentTotals: Number(wrongPayments[0].count),
    invalidReviews: Number(wrongReviews[0].count),
    wrongInvoices: Number(wrongInvoices[0].count),
    wrongRefunds: Number(wrongRefunds[0].count),
    missingSampledPhotoObjects,
  };
  console.log(
    'Trạng thái booking quá khứ:',
    Object.fromEntries(statuses.map((row) => [row.status, Number(row.count)])),
  );
  console.log(
    'Booking theo thứ trong tuần:',
    Object.fromEntries(byWeekday),
    `Thứ Bảy / ngày thường: ${saturdayMultiplier.toFixed(2)}×`,
  );
  console.log('Kiểm tra:', issueCounts);
  if (Object.values(issueCounts).some((count) => count !== 0))
    process.exitCode = 1;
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
