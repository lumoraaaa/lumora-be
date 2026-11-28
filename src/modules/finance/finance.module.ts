import { Module } from '@nestjs/common';
import { InvoicesController, RevenueController } from './finance.controller.js';
import { InvoicesService } from './invoices.service.js';
import { RevenueService } from './revenue.service.js';

@Module({
  controllers: [RevenueController, InvoicesController],
  providers: [RevenueService, InvoicesService],
})
export class FinanceModule {}
