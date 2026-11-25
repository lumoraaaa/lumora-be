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
  CreatePhotographerDto,
  EquipmentDto,
  UpdateEquipmentDto,
  SetPhotographerStatusDto,
  UpdatePhotographerDto,
} from './staff.dto.js';
import { StaffService } from './staff.service.js';
import { AdminTableQueryDto } from '../admin-table.dto.js';

@ApiTags('photographers')
@Controller('admin/photographers')
@Roles('ADMIN')
export class AdminPhotographersController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  list() {
    return this.staff.list();
  }

  @Get('table')
  listTable(@Query() query: AdminTableQueryDto) {
    return this.staff.queryList(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.getById(id);
  }

  @Post()
  create(@Body() dto: CreatePhotographerDto) {
    return this.staff.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePhotographerDto,
  ) {
    return this.staff.update(id, dto);
  }

  @Patch(':id/status')
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetPhotographerStatusDto,
  ) {
    return this.staff.setStatus(id, dto);
  }

  @Get(':id/stats')
  stats(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.stats(id);
  }

  @Post(':id/resend-invite')
  resendInvite(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.resendInvite(id);
  }
}

@ApiTags('photographers')
@Controller('staff/profile')
@Roles('PHOTOGRAPHER')
export class PhotographerProfileController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  mine(@CurrentUser() user: AuthUser) {
    return this.staff.getMine(user.id);
  }

  @Patch()
  updateMine(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdatePhotographerDto,
  ) {
    return this.staff.updateMine(user.id, dto);
  }

  @Get('stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.staff.myStats(user.id);
  }

  @Post('equipment')
  addEquipment(@CurrentUser() user: AuthUser, @Body() dto: EquipmentDto) {
    return this.staff.addEquipment(user.id, dto);
  }

  @Patch('equipment/:id')
  updateEquipment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEquipmentDto,
  ) {
    return this.staff.updateEquipment(user.id, id, dto);
  }

  @Delete('equipment/:id')
  removeEquipment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.staff.removeEquipment(user.id, id);
  }
}
