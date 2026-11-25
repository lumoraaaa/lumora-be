import { Module } from '@nestjs/common';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import { ShootsModule } from '../shoots/shoots.module.js';
import { WorkspaceController } from './workspace.controller.js';
import { WorkspaceService } from './workspace.service.js';

@Module({
  imports: [ShootsModule],
  controllers: [WorkspaceController],
  providers: [WorkspaceService, PortfolioStorageService],
  exports: [WorkspaceService],
})
export class WorkspaceModule {}
