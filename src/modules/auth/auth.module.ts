import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { MailService } from './mail.service.js';
import { RolesGuard } from './roles.guard.js';
import { AuthRateLimitService } from './auth-rate-limit.service.js';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    MailService,
    AuthRateLimitService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
