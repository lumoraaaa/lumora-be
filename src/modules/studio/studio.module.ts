import { Module } from '@nestjs/common';
import {
  AdminStudioController,
  PublicStudioController,
} from './studio.controller.js';
import { StudioService } from './studio.service.js';

@Module({
  controllers: [PublicStudioController, AdminStudioController],
  providers: [StudioService],
  exports: [StudioService],
})
export class StudioModule {}
