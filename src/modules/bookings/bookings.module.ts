import { Module } from '@nestjs/common';
import {
  AdminBookingRescheduleController,
  CustomerBookingsController,
  MyBookingsController,
} from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { CancellationService } from './cancellation.service.js';

@Module({
  controllers: [
    CustomerBookingsController,
    MyBookingsController,
    AdminBookingRescheduleController,
  ],
  providers: [BookingsService, CancellationService],
  exports: [BookingsService, CancellationService],
})
export class BookingsModule {}
