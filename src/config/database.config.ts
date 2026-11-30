import { registerAs } from '@nestjs/config';
import { env } from './env.js';

export const databaseConfig = registerAs('database', () => ({
  DATABASE_URL: env.DATABASE_URL,
}));
