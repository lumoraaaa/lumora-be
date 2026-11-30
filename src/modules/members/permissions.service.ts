import { Injectable, OnModuleInit, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import type { UserRole } from '../../generated/prisma/enums.js';

export type Audience = 'GUEST' | UserRole;

export type RouteAccess = {
  method: string;
  path: string;
  /** PUBLIC: anyone, ROLES: listed roles only, SIGNED_IN: any account. */
  kind: 'PUBLIC' | 'SIGNED_IN' | 'ROLES';
  audiences: Audience[];
};

export type PermissionModule = {
  key: string;
  routes: RouteAccess[];
  /** Per audience: how many of the module's routes it can call. */
  access: Record<Audience, number>;
};

const AUDIENCES: Audience[] = ['GUEST', 'CUSTOMER', 'PHOTOGRAPHER', 'ADMIN'];
const SIGNED_IN: Audience[] = ['CUSTOMER', 'PHOTOGRAPHER', 'ADMIN'];
const SWAGGER_TAGS = 'swagger/apiUseTags';

/**
 * Builds the permission matrix from the decorators the guards actually read
 * (`@Public`, `@OptionalAuth`, `@Roles`), so the admin screen can never drift
 * from what the API enforces.
 */
@Injectable()
export class PermissionsService implements OnModuleInit {
  private modules: PermissionModule[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  onModuleInit() {
    const byKey = new Map<string, RouteAccess[]>();
    for (const wrapper of this.discovery.getControllers()) {
      const { instance, metatype } = wrapper;
      if (!instance || !metatype) continue;
      const prototype = Object.getPrototypeOf(instance) as object;
      const base = this.paths(Reflect.getMetadata(PATH_METADATA, metatype));
      const tags = Reflect.getMetadata(SWAGGER_TAGS, metatype) as
        string[] | undefined;
      const key = tags?.[0] ?? metatype.name.replace(/Controller$/, '');
      for (const name of this.scanner.getAllMethodNames(prototype)) {
        const handler = (prototype as Record<string, unknown>)[name];
        if (typeof handler !== 'function') continue;
        const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as
          RequestMethod | undefined;
        if (requestMethod === undefined) continue;
        const subPaths = this.paths(
          Reflect.getMetadata(PATH_METADATA, handler),
        );
        const targets = [handler, metatype] as [
          (...args: unknown[]) => unknown,
          new (...args: unknown[]) => unknown,
        ];
        const isPublic =
          this.reflector.getAllAndOverride<boolean>('isPublic', targets) ||
          this.reflector.getAllAndOverride<boolean>('optionalAuth', targets);
        const roles = this.reflector.getAllAndOverride<UserRole[]>(
          'roles',
          targets,
        );
        const access: Pick<RouteAccess, 'kind' | 'audiences'> = isPublic
          ? { kind: 'PUBLIC', audiences: AUDIENCES }
          : roles?.length
            ? { kind: 'ROLES', audiences: roles }
            : { kind: 'SIGNED_IN', audiences: SIGNED_IN };
        for (const prefix of base)
          for (const sub of subPaths) {
            const routes = byKey.get(key) ?? [];
            routes.push({
              method: RequestMethod[requestMethod],
              path: joinPath(prefix, sub),
              ...access,
            });
            byKey.set(key, routes);
          }
      }
    }
    this.modules = [...byKey.entries()]
      .map(([key, routes]) => ({
        key,
        routes: routes.sort(
          (a, b) =>
            a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
        ),
        access: Object.fromEntries(
          AUDIENCES.map((audience) => [
            audience,
            routes.filter((route) => route.audiences.includes(audience)).length,
          ]),
        ) as Record<Audience, number>,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  matrix() {
    const routes = this.modules.flatMap((module) => module.routes);
    return {
      audiences: AUDIENCES,
      modules: this.modules,
      totals: {
        routes: routes.length,
        ...(Object.fromEntries(
          AUDIENCES.map((audience) => [
            audience,
            routes.filter((route) => route.audiences.includes(audience)).length,
          ]),
        ) as Record<Audience, number>),
      },
    };
  }

  private paths(value: unknown): string[] {
    if (Array.isArray(value)) return value.map(String);
    return [typeof value === 'string' ? value : '/'];
  }
}

function joinPath(...parts: string[]) {
  const path = parts
    .map((part) => part.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
  return `/${path}`;
}
