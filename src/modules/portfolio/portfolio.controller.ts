import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  CreatePortfolioDto,
  PortfolioQueryDto,
  PortfolioCoverDto,
  PortfolioStatusDto,
  ReorderPortfolioPhotosDto,
  StartPhotoUploadDto,
  UpdatePortfolioDto,
  UpdatePortfolioPhotoDto,
} from './portfolio.dto.js';
import { PortfolioService } from './portfolio.service.js';

@ApiTags('portfolio')
@Controller('portfolios')
@Public()
export class PublicPortfolioController {
  constructor(private readonly portfolio: PortfolioService) {}

  @Get()
  list(@Query() query: PortfolioQueryDto) {
    return this.portfolio.publicList(query);
  }

  @Get(':slug')
  detail(@Param('slug') slug: string) {
    return this.portfolio.publicDetail(slug);
  }
}

export abstract class ManagedPortfolioController {
  constructor(protected readonly portfolio: PortfolioService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: PortfolioQueryDto) {
    return this.portfolio.managedList(user, query);
  }

  @Get(':id')
  detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.portfolio.managedDetail(user, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePortfolioDto) {
    return this.portfolio.create(user, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePortfolioDto,
  ) {
    return this.portfolio.update(user, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.portfolio.remove(user, id);
  }

  @Post(':id/photos/upload-url')
  startUpload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartPhotoUploadDto,
  ) {
    return this.portfolio.startUpload(user, id, dto);
  }

  @Post(':id/photos/:photoId/complete')
  completeUpload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.portfolio.completeUpload(user, id, photoId);
  }

  @Patch(':id/photos/:photoId')
  updatePhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() dto: UpdatePortfolioPhotoDto,
  ) {
    return this.portfolio.updatePhoto(user, id, photoId, dto);
  }

  @Patch(':id/cover')
  cover(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PortfolioCoverDto,
  ) {
    return this.portfolio.setCover(user, id, dto.photoId ?? null);
  }

  @Put(':id/photos/order')
  reorder(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReorderPortfolioPhotosDto,
  ) {
    return this.portfolio.reorderPhotos(user, id, dto.photoIds);
  }

  @Delete(':id/photos/:photoId')
  removePhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.portfolio.removePhoto(user, id, photoId);
  }
}

@ApiTags('portfolio-admin')
@Controller('admin/portfolios')
@Roles('ADMIN')
export class AdminPortfolioController extends ManagedPortfolioController {
  constructor(portfolio: PortfolioService) {
    super(portfolio);
  }
  @Patch(':id/status')
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PortfolioStatusDto,
  ) {
    return this.portfolio.setStatus(user, id, dto.status, dto.note);
  }
}

@ApiTags('portfolio-staff')
@Controller('staff/portfolios')
@Roles('PHOTOGRAPHER')
export class StaffPortfolioController extends ManagedPortfolioController {
  constructor(portfolio: PortfolioService) {
    super(portfolio);
  }

  @Post(':id/submit')
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.portfolio.submit(user, id);
  }

  @Post(':id/withdraw')
  withdraw(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.portfolio.withdraw(user, id);
  }
}
