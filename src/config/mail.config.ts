import { registerAs } from '@nestjs/config';
import { env } from './env.js';

export const mailConfig = registerAs('mail', () => ({
  MAIL_SMTP_HOST: env.MAIL_SMTP_HOST,
  MAIL_SMTP_PORT: env.MAIL_SMTP_PORT,
  MAIL_FROM: env.MAIL_FROM,
}));
