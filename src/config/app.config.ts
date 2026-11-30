import { registerAs } from '@nestjs/config';
import { env } from './env.js';

export const appConfig = registerAs('app', () => ({
  NODE_ENV: env.NODE_ENV,
  PORT: env.PORT,
  APP_PUBLIC_URL: env.APP_PUBLIC_URL,
}));
