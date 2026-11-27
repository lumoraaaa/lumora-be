import { Module } from '@nestjs/common';
import {
  AdminReviewsController,
  AdminSupportController,
  CustomerReviewsController,
  CustomerSupportController,
  PublicReviewsController,
} from './aftercare.controller.js';
import { AftercareService } from './aftercare.service.js';

@Module({
  controllers: [
    CustomerReviewsController,
    AdminReviewsController,
    PublicReviewsController,
    CustomerSupportController,
    AdminSupportController,
  ],
  providers: [AftercareService],
})
export class AftercareModule {}
