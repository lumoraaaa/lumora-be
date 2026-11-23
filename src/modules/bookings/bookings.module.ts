import { Module } from '@nestjs/common';
import {
  AdminBookingRescheduleController,
  CustomerBookingsController,
  MyBookingsController,
} from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';

@Module({
  controllers: [
    CustomerBookingsController,
    MyBookingsController,
    AdminBookingRescheduleController,
  ],
  providers: [BookingsService],
  exports: [BookingsService],
})
export class BookingsModule {}
