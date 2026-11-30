import { registerAs } from '@nestjs/config';
import { env } from './env.js';

export const corsConfig = registerAs('cors', () => ({
  CORS_ORIGIN: env.CORS_ORIGIN,
}));
