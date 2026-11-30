import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { mailConfig } from '../../config/mail.config.js';
import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly transport: ReturnType<typeof nodemailer.createTransport>;

  constructor(
    @Inject(mailConfig.KEY)
    private readonly mail: ConfigType<typeof mailConfig>,
  ) {
    this.transport = nodemailer.createTransport({
      host: this.mail.MAIL_SMTP_HOST,
      port: this.mail.MAIL_SMTP_PORT,
    });
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    await this.transport.sendMail({
      from: this.mail.MAIL_FROM,
      to,
      subject,
      text,
    });
  }
}
