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
  ChangeMemberRoleDto,
  InviteMemberDto,
  MemberTableQueryDto,
  RevokeMemberSessionsDto,
  SetMemberStatusDto,
} from './members.dto.js';
import { MembersService } from './members.service.js';
import { PermissionsService } from './permissions.service.js';

@ApiTags('members')
@Controller('admin/members')
@Roles('ADMIN')
export class AdminMembersController {
  constructor(
    private readonly members: MembersService,
    private readonly permissions: PermissionsService,
  ) {}

  @Get()
  list(@Query() query: MemberTableQueryDto) {
    return this.members.list(query);
  }

  @Get('permissions')
  matrix() {
    return this.permissions.matrix();
  }

  @Get('audit')
  audit() {
    return this.members.auditLog();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.members.get(id);
  }

  @Post()
  invite(@CurrentUser() user: AuthUser, @Body() dto: InviteMemberDto) {
    return this.members.invite(user, dto);
  }

  @Post(':id/resend-invite')
  resendInvite(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.members.resendInvite(user, id);
  }

  @Delete(':id')
  cancelInvite(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.members.cancelInvite(user, id);
  }

  @Patch(':id/role')
  changeRole(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeMemberRoleDto,
  ) {
    return this.members.changeRole(user, id, dto);
  }

  @Patch(':id/status')
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetMemberStatusDto,
  ) {
    return this.members.setStatus(user, id, dto);
  }

  @Post(':id/sessions/revoke')
  revokeSessions(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RevokeMemberSessionsDto,
  ) {
    return this.members.revokeSessions(user, id, dto);
  }
}
