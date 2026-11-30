import { Module } from '@nestjs/common';
import { WebsiteService } from './website.service.js';
import {
  AdminWebsiteController,
  PublicWebsiteController,
} from './website.controller.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';

@Module({
  controllers: [AdminWebsiteController, PublicWebsiteController],
  providers: [WebsiteService, PortfolioStorageService],
})
export class WebsiteModule {}
