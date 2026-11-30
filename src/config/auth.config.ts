import { registerAs } from '@nestjs/config';
import { env } from './env.js';

export const authConfig = registerAs('auth', () => ({
  AUTH_JWT_SECRET: env.AUTH_JWT_SECRET,
}));
