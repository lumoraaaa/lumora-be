import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { EligibleInvoiceQueryDto, InvoiceQueryDto, RevenueQueryDto, VoidInvoiceDto } from './finance.dto.js';
import { InvoicesService } from './invoices.service.js';
import { RevenueService } from './revenue.service.js';

@ApiTags('admin-finance')
@Roles('ADMIN')
@Controller('admin/revenue')
export class RevenueController {
  constructor(private readonly revenue: RevenueService) {}

  @Get()
  report(@Query() query: RevenueQueryDto) {
    return this.revenue.report(query);
  }
}

@ApiTags('admin-invoices')
@Roles('ADMIN')
@Controller('admin/invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  list(@Query() query: InvoiceQueryDto) {
    return this.invoices.list(query);
  }

  @Get('eligible')
  eligible(@Query() query: EligibleInvoiceQueryDto) {
    return this.invoices.eligible(query);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.detail(id);
  }

  @Post('bookings/:bookingId')
  issue(@CurrentUser() user: AuthUser, @Param('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.invoices.issue(user, bookingId);
  }

  @Patch(':id/void')
  void(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidInvoiceDto) {
    return this.invoices.void(user, id, dto.reason);
  }
}
