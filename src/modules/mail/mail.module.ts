import { Global, Module } from '@nestjs/common';
import { MailService } from '../auth/mail.service.js';

@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
