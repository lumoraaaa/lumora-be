import { registerAs } from '@nestjs/config';
import { env } from './env.js';

export const storageConfig = registerAs('storage', () => ({
  STORAGE_S3_ENDPOINT: env.STORAGE_S3_ENDPOINT,
  STORAGE_S3_REGION: env.STORAGE_S3_REGION,
  STORAGE_S3_BUCKET: env.STORAGE_S3_BUCKET,
  STORAGE_S3_ACCESS_KEY: env.STORAGE_S3_ACCESS_KEY,
  STORAGE_S3_SECRET_KEY: env.STORAGE_S3_SECRET_KEY,
}));
