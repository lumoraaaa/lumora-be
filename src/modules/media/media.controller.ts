import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { MediaQueryDto, MediaUpdateDto, MediaUploadDto } from './media.dto.js';
import { MediaService } from './media.service.js';

abstract class ManagedMediaController {
  constructor(protected readonly media: MediaService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: MediaQueryDto) {
    return this.media.list(user, query);
  }

  @Post('upload-url')
  upload(@CurrentUser() user: AuthUser, @Body() dto: MediaUploadDto) {
    return this.media.startUpload(user, dto);
  }

  @Post(':id/complete')
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.completeUpload(user, id);
  }

  @Get(':id/url')
  url(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.media.url(user, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MediaUpdateDto,
  ) {
    return this.media.update(user, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.remove(user, id);
  }
}

@ApiTags('media-admin')
@Controller('admin/media')
@Roles('ADMIN')
export class AdminMediaController extends ManagedMediaController {
  constructor(media: MediaService) {
    super(media);
  }
}

@ApiTags('media-staff')
@Controller('staff/media')
@Roles('PHOTOGRAPHER')
export class StaffMediaController extends ManagedMediaController {
  constructor(media: MediaService) {
    super(media);
  }
}
