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
import {
  CreateShootDto,
  CreateTimeBlockDto,
  ReassignPhotographerDto,
  ReplaceWeeklyHoursDto,
  RevisionDto,
  ScheduleQueryDto,
  ShootPhotoUploadDto,
  ShootQueryDto,
  ShootStatusDto,
} from './shoots.dto.js';
import { ShootsService } from './shoots.service.js';

@ApiTags('photographer-workspace')
@Controller('staff')
@Roles('PHOTOGRAPHER')
export class StaffShootsController {
  constructor(private readonly shoots: ShootsService) {}

  @Get('dashboard') dashboard(@CurrentUser() user: AuthUser) {
    return this.shoots.dashboard(user);
  }
  @Get('schedule') schedule(
    @CurrentUser() user: AuthUser,
    @Query() query: ScheduleQueryDto,
  ) {
    return this.shoots.schedule(user, query);
  }
  @Patch('schedule/weekly') weekly(
    @CurrentUser() user: AuthUser,
    @Body() dto: ReplaceWeeklyHoursDto,
  ) {
    return this.shoots.replaceWeekly(user, dto);
  }
  @Post('schedule/blocks') addBlock(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTimeBlockDto,
  ) {
    return this.shoots.addBlock(user, dto);
  }
  @Delete('schedule/blocks/:id') removeBlock(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.shoots.removeBlock(user, id);
  }
  @Get('bookings') list(
    @CurrentUser() user: AuthUser,
    @Query() query: ShootQueryDto,
  ) {
    return this.shoots.list(user, query);
  }
  @Get('bookings/:id') detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.shoots.get(user, id);
  }
  @Patch('bookings/:id/status') status(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShootStatusDto,
  ) {
    return this.shoots.transition(user, id, dto.status);
  }
  @Post('bookings/:id/photos/upload-url') upload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShootPhotoUploadDto,
  ) {
    return this.shoots.startPhoto(user, id, dto);
  }
  @Post('bookings/:id/photos/:photoId/complete') complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.shoots.completePhoto(user, id, photoId);
  }
  @Get('bookings/:id/photos/:photoId/url') url(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.shoots.photoUrl(user, id, photoId);
  }
  @Delete('bookings/:id/photos/:photoId') remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.shoots.removePhoto(user, id, photoId);
  }
  @Patch('bookings/:id/photos/:photoId/resolve') resolve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.shoots.resolveRevision(user, id, photoId);
  }
}

@ApiTags('admin-shoots')
@Controller('admin/bookings')
@Roles('ADMIN')
export class AdminShootsController {
  constructor(private readonly shoots: ShootsService) {}

  @Get() list(@CurrentUser() user: AuthUser, @Query() query: ShootQueryDto) {
    return this.shoots.list(user, query);
  }
  @Get(':id') detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.shoots.get(user, id);
  }
  @Post() create(@CurrentUser() user: AuthUser, @Body() dto: CreateShootDto) {
    return this.shoots.create(user, dto);
  }
  @Get(':id/available-photographers') availablePhotographers(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.shoots.availablePhotographers(user, id);
  }
  @Patch(':id/photographer') reassignPhotographer(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReassignPhotographerDto,
  ) {
    return this.shoots.reassignPhotographer(user, id, dto);
  }
  @Patch(':id/status') status(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShootStatusDto,
  ) {
    return this.shoots.transition(user, id, dto.status);
  }
  @Get(':id/photos/:photoId/url') url(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.shoots.photoUrl(user, id, photoId);
  }
  @Post(':id/photos/:photoId/revision') async revision(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() dto: RevisionDto,
  ) {
    await this.shoots.get(user, id);
    await this.shoots.requestRevision(user, id, photoId, dto.note);
    return this.shoots.get(user, id);
  }
}
