import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';

@Injectable()
export class MailService {
  private readonly transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
  });

  async send(to: string, subject: string, text: string): Promise<void> {
    await this.transport.sendMail({ from: env.MAIL_FROM, to, subject, text });
  }
}
