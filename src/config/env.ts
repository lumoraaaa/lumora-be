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
  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  MAIL_FROM: z.string().min(3).default('Lumora <no-reply@lumora.local>'),
});

const result = environmentSchema.safeParse(process.env);
if (!result.success) {
  throw new Error(`Invalid environment: ${z.prettifyError(result.error)}`);
}

export const env = result.data;
