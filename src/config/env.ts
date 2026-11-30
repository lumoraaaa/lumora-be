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
  CORS_ORIGIN: z.url().default('http://localhost:3100'),
  APP_PUBLIC_URL: z.url().default('http://localhost:3100'),
  AUTH_JWT_SECRET: z.string().min(32),
  PAYMENT_SANDBOX_WEBHOOK_SECRET: z.string().min(32).optional(),
  PAYMENT_PROVIDER: z.enum(['sandbox', 'sepay']).default('sandbox'),
  PAYMENT_SEPAY_BANK_CODE: z.string().min(2).max(40).optional(),
  PAYMENT_SEPAY_ACCOUNT_NUMBER: z
    .string()
    .regex(/^[0-9A-Za-z]{4,30}$/)
    .optional(),
  PAYMENT_SEPAY_ACCOUNT_NAME: z.string().min(2).max(100).optional(),
  PAYMENT_SEPAY_PAYMENT_CODE_PREFIX: z
    .string()
    .regex(/^[A-Z]{2,5}$/)
    .default('LMR'),
  PAYMENT_SEPAY_REFUND_CODE_PREFIX: z
    .string()
    .regex(/^[A-Z]{2,5}$/)
    .default('LMHT'),
  PAYMENT_SEPAY_WEBHOOK_AUTH: z.enum(['hmac', 'apikey']).default('hmac'),
  PAYMENT_SEPAY_WEBHOOK_SECRET: z.string().min(16).optional(),
  PAYMENT_SEPAY_API_KEY: z.string().min(16).optional(),
  PAYMENT_SEPAY_QR_BASE_URL: z.url().default('https://qr.sepay.vn/img'),
  MAIL_SMTP_HOST: z.string().min(1).default('localhost'),
  MAIL_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  MAIL_FROM: z.string().min(3).default('Lumora <no-reply@lumora.local>'),
  STORAGE_S3_ENDPOINT: z.url().default('http://localhost:9000'),
  STORAGE_S3_REGION: z.string().min(1).default('us-east-1'),
  STORAGE_S3_BUCKET: z.string().min(3).default('lumora-portfolio'),
  STORAGE_S3_ACCESS_KEY: z.string().min(1).default('lumora_local'),
  STORAGE_S3_SECRET_KEY: z.string().min(1).default('lumora_local_secret'),
  /** Master switch for the AI assistant; admins can still disable it in settings. */
  AI_CHAT_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Provider used when the admin settings row does not exist yet. */
  AI_CHAT_PROVIDER: z
    .enum(['anthropic', 'openai', 'fake'])
    .default('anthropic'),
  /** Defaults per provider: claude-haiku-5-5, gpt-6-luna or fake. */
  AI_CHAT_MODEL: z.string().min(1).max(100).optional(),
  AI_ANTHROPIC_API_KEY: z.string().min(20).optional(),
  AI_ANTHROPIC_BASE_URL: z.url().default('https://api.anthropic.com'),
  AI_CHAT_REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(2000)
    .max(120000)
    .default(20000),
  /**
   * Embeddings for the knowledge base. `openai` calls the Embeddings API;
   * `local` is an offline lexical (character n-gram hashing) embedding for
   * development and tests: it does not understand meaning.
   */
  AI_EMBEDDING_PROVIDER: z.enum(['openai', 'local']).default('openai'),
  /** Defaults: text-embedding-3-small/1536 for openai, local-hash-v1/1024 for local. */
  AI_EMBEDDING_MODEL: z.string().min(1).max(100).optional(),
  AI_EMBEDDING_DIMENSIONS: z.coerce.number().int().min(64).max(4096).optional(),
  AI_OPENAI_API_KEY: z.string().min(20).optional(),
  AI_OPENAI_BASE_URL: z.url().default('https://api.openai.com'),
  AI_EMBEDDING_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(2000)
    .max(120000)
    .default(15000),
  /** Runs the background indexing worker in this process. */
  AI_RAG_INDEXER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

// Treat `KEY=` lines in .env as unset so optional settings can stay blank.
const result = environmentSchema.safeParse(
  Object.fromEntries(
    Object.entries(process.env).filter(([, value]) => value !== ''),
  ),
);
if (!result.success) {
  const invalid = [
    ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
  ].join(', ');
  throw new Error(
    `Invalid environment variables: ${invalid}. Values are omitted.`,
  );
}

if (result.data.NODE_ENV === 'production') {
  const required = [
    'APP_PUBLIC_URL',
    'CORS_ORIGIN',
    'MAIL_SMTP_HOST',
    'MAIL_SMTP_PORT',
    'MAIL_FROM',
  ].filter((key) => !process.env[key]);
  if (required.length)
    throw new Error(
      `Production environment variables are required: ${required.join(', ')}.`,
    );
}

if (
  result.data.NODE_ENV === 'production' &&
  [
    'STORAGE_S3_ENDPOINT',
    'STORAGE_S3_BUCKET',
    'STORAGE_S3_ACCESS_KEY',
    'STORAGE_S3_SECRET_KEY',
  ].some((key) => !process.env[key])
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
    'PAYMENT_SEPAY_BANK_CODE',
    'PAYMENT_SEPAY_ACCOUNT_NUMBER',
    'PAYMENT_SEPAY_ACCOUNT_NAME',
    result.data.PAYMENT_SEPAY_WEBHOOK_AUTH === 'hmac'
      ? 'PAYMENT_SEPAY_WEBHOOK_SECRET'
      : 'PAYMENT_SEPAY_API_KEY',
  ].filter((key) => !process.env[key]);
  if (missing.length)
    throw new Error(
      `SePay configuration is incomplete: ${missing.join(', ')}.`,
    );
}

if (
  result.data.NODE_ENV === 'production' &&
  result.data.AI_CHAT_ENABLED &&
  result.data.AI_CHAT_PROVIDER === 'fake'
) {
  throw new Error('Production cannot use AI_CHAT_PROVIDER=fake.');
}

if (
  result.data.AI_CHAT_ENABLED &&
  result.data.AI_CHAT_PROVIDER === 'anthropic' &&
  !result.data.AI_ANTHROPIC_API_KEY
) {
  throw new Error(
    'AI_ANTHROPIC_API_KEY is required when Anthropic chat is enabled.',
  );
}

if (
  result.data.AI_CHAT_ENABLED &&
  result.data.AI_CHAT_PROVIDER === 'openai' &&
  !result.data.AI_OPENAI_API_KEY
) {
  throw new Error('AI_OPENAI_API_KEY is required when OpenAI chat is enabled.');
}

if (
  result.data.AI_CHAT_ENABLED &&
  result.data.AI_CHAT_PROVIDER === 'anthropic' &&
  result.data.AI_EMBEDDING_PROVIDER === 'openai' &&
  !result.data.AI_OPENAI_API_KEY
) {
  throw new Error(
    'AI_OPENAI_API_KEY is required when OpenAI embeddings are enabled.',
  );
}

if (
  result.data.NODE_ENV === 'production' &&
  result.data.AI_RAG_INDEXER_ENABLED &&
  result.data.AI_EMBEDDING_PROVIDER === 'openai' &&
  !result.data.AI_OPENAI_API_KEY
) {
  throw new Error(
    'AI_OPENAI_API_KEY is required for the production OpenAI indexer.',
  );
}

if (
  result.data.PAYMENT_SEPAY_PAYMENT_CODE_PREFIX ===
    result.data.PAYMENT_SEPAY_REFUND_CODE_PREFIX ||
  result.data.PAYMENT_SEPAY_REFUND_CODE_PREFIX.startsWith(
    result.data.PAYMENT_SEPAY_PAYMENT_CODE_PREFIX,
  ) ||
  result.data.PAYMENT_SEPAY_PAYMENT_CODE_PREFIX.startsWith(
    result.data.PAYMENT_SEPAY_REFUND_CODE_PREFIX,
  )
) {
  throw new Error('SePay payment and refund code prefixes must not overlap.');
}

export const env = result.data;
