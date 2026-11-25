import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import {
  AdminShootsController,
  StaffShootsController,
} from './shoots.controller.js';
import { ShootsService } from './shoots.service.js';

@Module({
  imports: [BookingsModule],
  controllers: [AdminShootsController, StaffShootsController],
  providers: [ShootsService, PortfolioStorageService],
  exports: [ShootsService],
})
export class ShootsModule {}
