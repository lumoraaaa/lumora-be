import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module.js';
import { AdminMembersController } from './members.controller.js';
import { MembersService } from './members.service.js';
import { PermissionsService } from './permissions.service.js';

@Module({
  imports: [AuthModule, DiscoveryModule],
  controllers: [AdminMembersController],
  providers: [MembersService, PermissionsService],
})
export class MembersModule {}
