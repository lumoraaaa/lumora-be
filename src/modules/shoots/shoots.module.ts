import { Module } from '@nestjs/common';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import {
  AdminShootsController,
  StaffShootsController,
} from './shoots.controller.js';
import { ShootsService } from './shoots.service.js';

@Module({
  controllers: [AdminShootsController, StaffShootsController],
  providers: [ShootsService, PortfolioStorageService],
})
export class ShootsModule {}
