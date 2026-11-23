import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { BookingsService } from './bookings.service.js';
import { CancellationService } from './cancellation.service.js';
import {
  AdminCancelBookingDto,
  CancelBookingDto,
  CancellationQuoteQueryDto,
  RefundAccountDto,
  CreateBookingDto,
  CustomerBookingQueryDto,
  DecideRescheduleDto,
  RequestRescheduleDto,
} from './bookings.dto.js';

@ApiTags('customer-bookings')
@Roles('CUSTOMER')
@Controller('bookings')
export class CustomerBookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly cancellations: CancellationService,
  ) {}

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
    return this.bookings.expireDue().then(() =>
      this.cancellations.cancel({
        bookingId: id,
        actor: user,
        initiator: 'CUSTOMER',
        reason: dto.reason,
        refundAccount: dto.refundAccount,
        customerId: user.id,
      }),
    );
  }

  @Get(':id/cancellation-quote')
  cancellationQuote(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bookings
      .expireDue()
      .then(() => this.cancellations.quote(id, 'CUSTOMER', user.id));
  }

  @Put(':id/refund-account')
  updateRefundAccount(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundAccountDto,
  ) {
    return this.cancellations.updateRefundAccount(user, id, dto);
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
  constructor(
    private readonly bookings: BookingsService,
    private readonly cancellations: CancellationService,
  ) {}

  @Get(':id/cancellation-quote')
  cancellationQuote(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CancellationQuoteQueryDto,
  ) {
    return this.cancellations.quote(id, query.initiator);
  }

  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminCancelBookingDto,
  ) {
    return this.cancellations.cancel({
      bookingId: id,
      actor: user,
      initiator: dto.initiator,
      reason: dto.reason,
      refundAccount: dto.refundAccount,
    });
  }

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
