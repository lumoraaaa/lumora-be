import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { authConfig } from '../../config/auth.config.js';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { jwtVerify } from 'jose';
import type { Request } from 'express';
import { PrismaService } from '../database/prisma.service.js';
import type { AuthUser } from './auth.types.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(authConfig.KEY)
    private readonly auth: ConfigType<typeof authConfig>,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>('isPublic', [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }
    const optional = this.reflector.getAllAndOverride<boolean>('optionalAuth', [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context
      .switchToHttp()
      .getRequest<
        Request & { cookies?: Record<string, string>; user?: AuthUser }
      >();
    const token = request.cookies?.lumora_access;
    if (!token) {
      if (optional) return true;
      throw new UnauthorizedException();
    }
    try {
      const { payload } = await jwtVerify(
        token,
        new TextEncoder().encode(this.auth.AUTH_JWT_SECRET),
        {
          issuer: 'lumora',
          audience: 'lumora-web',
        },
      );
      if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string')
        throw new Error('Invalid token');
      const session = await this.prisma.authSession.findUnique({
        where: { id: payload.sid },
        include: { user: true },
      });
      if (
        !session ||
        session.userId !== payload.sub ||
        session.revokedAt ||
        session.expiresAt <= new Date() ||
        session.user.status !== 'ACTIVE'
      ) {
        throw new Error('Inactive session');
      }
      request.user = {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        role: session.user.role,
        sessionId: session.id,
      };
      return true;
    } catch {
      if (optional) return true;
      throw new UnauthorizedException();
    }
  }
}
