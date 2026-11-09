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
});

const result = environmentSchema.safeParse(process.env);
if (!result.success) {
  throw new Error(`Invalid environment: ${z.prettifyError(result.error)}`);
}

export const env = result.data;
