import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import {
  AdminPaymentsController,
  CustomerPaymentsController,
  SandboxPaymentsController,
  SandboxWebhookController,
} from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [BookingsModule],
  controllers: [
    CustomerPaymentsController,
    AdminPaymentsController,
    SandboxPaymentsController,
    SandboxWebhookController,
  ],
  providers: [PaymentsService],
})
export class PaymentsModule {}
