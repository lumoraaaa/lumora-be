import 'dotenv/config';
import { z } from 'zod';

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3101),
  DATABASE_URL: z
    .url()
    .refine(
      (value) =>
        value.startsWith('postgresql://') || value.startsWith('postgres://'),
      'Must be a PostgreSQL URL',
    ),
  REDIS_URL: z
    .url()
    .refine(
      (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
      'Must be a Redis URL',
    ),
  FRONTEND_ORIGIN: z.url().default('http://localhost:3100'),
  APP_URL: z.url().default('http://localhost:3100'),
  JWT_SECRET: z.string().min(32),
  PAYMENT_WEBHOOK_SECRET: z.string().min(32).optional(),
  PAYMENT_PROVIDER: z.enum(['sandbox', 'sepay']).default('sandbox'),
  SEPAY_BANK_CODE: z.string().min(2).max(40).optional(),
  SEPAY_ACCOUNT_NUMBER: z
    .string()
    .regex(/^[0-9A-Za-z]{4,30}$/)
    .optional(),
  SEPAY_ACCOUNT_NAME: z.string().min(2).max(100).optional(),
  SEPAY_PAYMENT_CODE_PREFIX: z
    .string()
    .regex(/^[A-Z]{2,5}$/)
    .default('LMR'),
  SEPAY_REFUND_CODE_PREFIX: z
    .string()
    .regex(/^[A-Z]{2,5}$/)
    .default('LMHT'),
  SEPAY_WEBHOOK_AUTH: z.enum(['hmac', 'apikey']).default('hmac'),
  SEPAY_WEBHOOK_SECRET: z.string().min(16).optional(),
  SEPAY_API_KEY: z.string().min(16).optional(),
  SEPAY_QR_BASE_URL: z.url().default('https://qr.sepay.vn/img'),
  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  MAIL_FROM: z.string().min(3).default('Lumora <no-reply@lumora.local>'),
  S3_ENDPOINT: z.url().default('http://localhost:9000'),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3).default('lumora-portfolio'),
  S3_ACCESS_KEY: z.string().min(1).default('lumora_local'),
  S3_SECRET_KEY: z.string().min(1).default('lumora_local_secret'),
});

// Treat `KEY=` lines in .env as unset so optional settings can stay blank.
const result = environmentSchema.safeParse(
  Object.fromEntries(
    Object.entries(process.env).filter(([, value]) => value !== ''),
  ),
);
if (!result.success) {
  throw new Error(`Invalid environment: ${z.prettifyError(result.error)}`);
}

if (
  result.data.NODE_ENV === 'production' &&
  ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'].some(
    (key) => !process.env[key],
  )
) {
  throw new Error('Production object storage configuration is required.');
}

if (
  result.data.NODE_ENV === 'production' &&
  result.data.PAYMENT_PROVIDER !== 'sepay'
) {
  throw new Error('Production requires PAYMENT_PROVIDER=sepay.');
}

if (result.data.PAYMENT_PROVIDER === 'sepay') {
  const missing = [
    'SEPAY_BANK_CODE',
    'SEPAY_ACCOUNT_NUMBER',
    'SEPAY_ACCOUNT_NAME',
    result.data.SEPAY_WEBHOOK_AUTH === 'hmac'
      ? 'SEPAY_WEBHOOK_SECRET'
      : 'SEPAY_API_KEY',
  ].filter((key) => !process.env[key]);
  if (missing.length)
    throw new Error(
      `SePay configuration is incomplete: ${missing.join(', ')}.`,
    );
}

if (
  result.data.SEPAY_PAYMENT_CODE_PREFIX ===
    result.data.SEPAY_REFUND_CODE_PREFIX ||
  result.data.SEPAY_REFUND_CODE_PREFIX.startsWith(
    result.data.SEPAY_PAYMENT_CODE_PREFIX,
  ) ||
  result.data.SEPAY_PAYMENT_CODE_PREFIX.startsWith(
    result.data.SEPAY_REFUND_CODE_PREFIX,
  )
) {
  throw new Error('SePay payment and refund code prefixes must not overlap.');
}

export const env = result.data;
