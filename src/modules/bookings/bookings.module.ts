import { Module } from '@nestjs/common';
import {
  CustomerBookingsController,
  MyBookingsController,
} from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';

@Module({
  controllers: [CustomerBookingsController, MyBookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
