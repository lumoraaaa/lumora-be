import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  AdminBankTransactionQueryDto,
  AdminRefundQueryDto,
  CompleteRefundDto,
  CreateRefundRequestDto,
  AdminPaymentQueryDto,
  RecordFinalPaymentDto,
  RecordRefundDto,
  SandboxCheckoutDto,
  SandboxWebhookDto,
} from './payments.dto.js';
import { PaymentsService } from './payments.service.js';
import { verifySandboxWebhook } from './sandbox-provider.js';
import { VIETQR_BANKS, verifySepayWebhook } from './sepay-provider.js';

@ApiTags('customer-payments')
@Roles('CUSTOMER')
@Controller('bookings/:bookingId/payments')
export class CustomerPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('prepay')
  createPrepayment(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.payments.createPrepayment(user, bookingId);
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

  @Get('refunds')
  refunds(@Query() query: AdminRefundQueryDto) {
    return this.payments.adminRefunds(query);
  }

  @Post('refunds/:refundId/complete')
  completeRefund(
    @CurrentUser() user: AuthUser,
    @Param('refundId', ParseUUIDPipe) refundId: string,
    @Body() dto: CompleteRefundDto,
  ) {
    return this.payments.completeRefund(user, refundId, dto);
  }

  @Get('bank-transactions')
  bankTransactions(@Query() query: AdminBankTransactionQueryDto) {
    return this.payments.adminBankTransactions(query);
  }

  @Get('bookings/:bookingId/qr')
  bookingQr(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.payments.bookingQr(user, bookingId);
  }

  @Post('bookings/:bookingId/qr')
  openBookingQr(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.payments.openBookingQr(user, bookingId);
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

  @Post(':id/refund-requests')
  createRefundRequest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRefundRequestDto,
  ) {
    return this.payments.createRefundRequest(user, id, dto);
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

@ApiTags('photographer-payments')
@Roles('PHOTOGRAPHER')
@Controller('staff/payments')
export class StaffPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('bookings/:bookingId/qr')
  bookingQr(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.payments.bookingQr(user, bookingId);
  }

  @Post('bookings/:bookingId/qr')
  openBookingQr(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.payments.openBookingQr(user, bookingId);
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
    return this.payments.applyProviderEvent(dto, 'SANDBOX');
  }
}

@ApiTags('payment-banks')
@Public()
@Controller('payments/banks')
export class PaymentBanksController {
  @Get()
  list() {
    return VIETQR_BANKS;
  }
}

/**
 * Configure in my.sepay.vn → Webhooks: URL `<API>/api/v1/payment-webhooks/sepay`,
 * JSON body, authentication HMAC-SHA256 (recommended) or API Key.
 * SePay treats any response other than HTTP 200/201 with `success: true` as a
 * failure and retries.
 */
@ApiTags('payment-webhooks')
@Public()
@Controller('payment-webhooks/sepay')
export class SepayWebhookController {
  private readonly logger = new Logger(SepayWebhookController.name);
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @HttpCode(200)
  receive(
    @Req() request: RawBodyRequest<Request>,
    @Body() body: Record<string, unknown>,
    @Headers('x-sepay-signature') signature?: string,
    @Headers('x-sepay-timestamp') timestamp?: string,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      verifySepayWebhook({
        rawBody: request.rawBody,
        signature,
        timestamp,
        authorization,
      });
    } catch (error) {
      this.logger.warn('Rejected SePay webhook: invalid authentication.');
      throw error;
    }
    return this.payments.handleSepayWebhook(body);
  }
}
