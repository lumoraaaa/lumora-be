import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import {
  AdminPhotographersController,
  PhotographerProfileController,
} from './staff.controller.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AdminPhotographersController, PhotographerProfileController],
  providers: [StaffService],
})
export class StaffModule {}
