import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import {
  AdminPortfolioController,
  PublicPortfolioController,
  StaffPortfolioController,
} from './portfolio.controller.js';
import { PortfolioService } from './portfolio.service.js';
import { PortfolioStorageService } from './portfolio-storage.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [
    PublicPortfolioController,
    AdminPortfolioController,
    StaffPortfolioController,
  ],
  providers: [PortfolioService, PortfolioStorageService],
})
export class PortfolioModule {}
