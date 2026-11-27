import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public, Roles } from '../auth/auth.decorators.js';
import { AvailabilityQueryDto } from './availability.dto.js';
import { AvailabilityService } from './availability.service.js';

@ApiTags('availability')
@Controller('availability')
@Public()
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  get(@Query() query: AvailabilityQueryDto) {
    return this.availability.get(query);
  }
}

@ApiTags('admin-availability')
@Controller('admin/availability')
@Roles('ADMIN')
export class AdminAvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  get(@Query() query: AvailabilityQueryDto) {
    return this.availability.getAdmin(query);
  }
}
