import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AuthRateLimitService } from '../auth/auth-rate-limit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { ChangePasswordDto, UpdateAccountDto } from './account.dto.js';
import { AccountService } from './account.service.js';

/** Self-service account settings; every role may manage its own account. */
@ApiTags('account')
@Controller('me/account')
export class AccountController {
  constructor(
    private readonly account: AccountService,
    private readonly rate: AuthRateLimitService,
  ) {}

  @Get() profile(@CurrentUser() user: AuthUser) {
    return this.account.profile(user);
  }

  @Patch() update(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.account.update(user, dto);
  }

  @Post('password')
  @HttpCode(200)
  async password(
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.rate.check(request, `password:${user.id}`, 5, 900);
    return this.account.changePassword(user, dto);
  }

  @Get('sessions') sessions(@CurrentUser() user: AuthUser) {
    return this.account.sessions(user);
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  revokeOthers(@CurrentUser() user: AuthUser) {
    return this.account.revokeOtherSessions(user);
  }

  @Delete('sessions/:id') revoke(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.account.revokeSession(user, id);
  }

  @Get('overview')
  @Roles('CUSTOMER')
  overview(@CurrentUser() user: AuthUser) {
    return this.account.overview(user);
  }
}
