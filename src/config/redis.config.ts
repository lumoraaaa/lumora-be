import { registerAs } from '@nestjs/config';
import { env } from './env.js';

export const redisConfig = registerAs('redis', () => ({
  REDIS_URL: env.REDIS_URL,
}));
