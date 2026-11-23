import {
  Body,
  Controller,
  Get,
  Headers,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  AdminPaymentQueryDto,
  RecordFinalPaymentDto,
  RecordRefundDto,
  SandboxCheckoutDto,
  SandboxWebhookDto,
} from './payments.dto.js';
import { PaymentsService } from './payments.service.js';
import { verifySandboxWebhook } from './sandbox-provider.js';

@ApiTags('customer-payments')
@Roles('CUSTOMER')
@Controller('bookings/:bookingId/payments')
export class CustomerPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('deposit')
  createDeposit(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.payments.createDeposit(user, bookingId);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.payments.customerList(user, bookingId);
  }
}

@ApiTags('admin-payments')
@Roles('ADMIN')
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  list(@Query() query: AdminPaymentQueryDto) {
    return this.payments.adminList(query);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.adminDetail(id);
  }

  @Post('bookings/:bookingId/final')
  recordFinal(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: RecordFinalPaymentDto,
  ) {
    return this.payments.recordFinal(user, bookingId, dto);
  }

  @Post(':id/refunds')
  recordRefund(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordRefundDto,
  ) {
    return this.payments.recordRefund(user, id, dto);
  }
}

@ApiTags('payment-sandbox')
@Public()
@Controller('sandbox/payments')
export class SandboxPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get(':id')
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SandboxCheckoutDto,
  ) {
    return this.payments.sandboxDetails(id, query.token);
  }

  @Post(':id/complete')
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SandboxCheckoutDto,
  ) {
    return this.payments.sandboxComplete(id, dto.token);
  }
}

@ApiTags('payment-webhooks')
@Public()
@Controller('payment-webhooks/sandbox')
export class SandboxWebhookController {
  private readonly logger = new Logger(SandboxWebhookController.name);
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  receive(
    @Headers('x-lumora-timestamp') timestamp: string,
    @Headers('x-lumora-signature') signature: string,
    @Body() dto: SandboxWebhookDto,
  ) {
    try {
      verifySandboxWebhook(timestamp, signature, dto);
    } catch (error) {
      this.logger.warn(
        `Rejected payment callback ${dto.eventId} for ${dto.paymentId}: invalid signature or timestamp.`,
      );
      throw error;
    }
    return this.payments.applyProviderEvent(dto);
  }
}
