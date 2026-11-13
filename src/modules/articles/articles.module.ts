import { Module } from '@nestjs/common';
import {
  PublicArticlesController,
  AdminArticlesController,
} from './articles.controller.js';
import { ArticlesService } from './articles.service.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';

@Module({
  controllers: [PublicArticlesController, AdminArticlesController],
  providers: [ArticlesService, PortfolioStorageService],
})
export class ArticlesModule {}
