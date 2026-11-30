import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Request } from 'express';
import type { UserRole } from '../../generated/prisma/enums.js';
import type { AuthUser } from './auth.types.js';

export const Public = () => SetMetadata('isPublic', true);
/**
 * Route open to everyone that still identifies a signed-in caller: a valid
 * session sets `request.user`, a missing or invalid one leaves it undefined.
 */
export const OptionalAuth = () => SetMetadata('optionalAuth', true);
export const Roles = (...roles: UserRole[]) => SetMetadata('roles', roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user: AuthUser }>();
    return request.user;
  },
);
