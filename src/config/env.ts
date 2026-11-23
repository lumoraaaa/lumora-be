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
  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  MAIL_FROM: z.string().min(3).default('Lumora <no-reply@lumora.local>'),
  S3_ENDPOINT: z.url().default('http://localhost:9000'),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3).default('lumora-portfolio'),
  S3_ACCESS_KEY: z.string().min(1).default('lumora_local'),
  S3_SECRET_KEY: z.string().min(1).default('lumora_local_secret'),
});

const result = environmentSchema.safeParse(process.env);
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
  !result.data.PAYMENT_WEBHOOK_SECRET
) {
  throw new Error('Production payment webhook secret is required.');
}

export const env = result.data;
