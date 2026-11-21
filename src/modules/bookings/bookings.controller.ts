import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { BookingsService } from './bookings.service.js';
import {
  CancelBookingDto,
  CreateBookingDto,
  CustomerBookingQueryDto,
  DecideRescheduleDto,
  RequestRescheduleDto,
} from './bookings.dto.js';

@ApiTags('customer-bookings')
@Roles('CUSTOMER')
@Controller('bookings')
export class CustomerBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBookingDto) {
    return this.bookings.create(user, dto);
  }

  @Get(':id')
  detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bookings.get(user, id);
  }

  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
  ) {
    return this.bookings.cancel(user, id, dto.reason);
  }

  @Post(':id/reschedule')
  requestReschedule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestRescheduleDto,
  ) {
    return this.bookings.requestReschedule(user, id, dto);
  }
}

@ApiTags('admin-booking-reschedule')
@Roles('ADMIN')
@Controller('admin/bookings')
export class AdminBookingRescheduleController {
  constructor(private readonly bookings: BookingsService) {}

  @Patch(':id/reschedule')
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideRescheduleDto,
  ) {
    return this.bookings.decideReschedule(user, id, dto);
  }
}

@ApiTags('customer-bookings')
@Roles('CUSTOMER')
@Controller('me/bookings')
export class MyBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: CustomerBookingQueryDto) {
    return this.bookings.list(user, query);
  }
}
