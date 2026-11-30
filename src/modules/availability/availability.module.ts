import { Module } from '@nestjs/common';
import {
  AdminAvailabilityController,
  AvailabilityController,
} from './availability.controller.js';
import { AvailabilityService } from './availability.service.js';

@Module({
  controllers: [AvailabilityController, AdminAvailabilityController],
  providers: [AvailabilityService],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}
