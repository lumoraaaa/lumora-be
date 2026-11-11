import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public, Roles } from '../auth/auth.decorators.js';
import { StudioService } from './studio.service.js';
import { UpdateStudioDto } from './studio.dto.js';

@ApiTags('studio')
@Controller('studio')
export class PublicStudioController {
  constructor(private readonly studio: StudioService) {}

  @Public()
  @Get()
  get() {
    return this.studio.get();
  }
}

@ApiTags('studio')
@Controller('admin/studio')
@Roles('ADMIN')
export class AdminStudioController {
  constructor(private readonly studio: StudioService) {}

  @Patch()
  update(@Body() dto: UpdateStudioDto) {
    return this.studio.update(dto);
  }
}
