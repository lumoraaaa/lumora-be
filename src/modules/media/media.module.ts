import { Module } from '@nestjs/common';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import {
  AdminMediaController,
  StaffMediaController,
} from './media.controller.js';
import { MediaService } from './media.service.js';

@Module({
  controllers: [AdminMediaController, StaffMediaController],
  providers: [MediaService, PortfolioStorageService],
})
export class MediaModule {}
