import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../config/app.config.js';
import { authConfig } from '../../config/auth.config.js';
import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { SignJWT } from 'jose';
import type { Request, Response } from 'express';
import type { User } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { MailService } from './mail.service.js';
import { hashPassword, verifyPassword } from './password.js';
import type { AuthUser } from './auth.types.js';
import type {
  RegisterDto,
  LoginDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from './auth.dto.js';

const ACCESS_AGE_MS = 15 * 60 * 1000;
const REFRESH_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_AGE_MS = 30 * 60 * 1000;
const INVITE_AGE_MS = 48 * 60 * 60 * 1000;

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

export const publicUser = (user: User): AuthUser => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
});

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(appConfig.KEY) private readonly app: ConfigType<typeof appConfig>,
    @Inject(authConfig.KEY)
    private readonly auth: ConfigType<typeof authConfig>,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async register(
    dto: RegisterDto,
    response: Response,
    request?: Request,
  ): Promise<AuthUser> {
    const email = dto.email.trim().toLowerCase();
    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          name: dto.name.trim(),
          passwordHash: await hashPassword(dto.password),
        },
      });
      await this.issueSession(user, response, request);
      return publicUser(user);
    } catch (error) {
      if (this.isUniqueViolation(error))
        throw new ConflictException('Email already in use');
      throw error;
    }
  }

  async login(
    dto: LoginDto,
    response: Response,
    request?: Request,
  ): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
    });
    if (
      !user ||
      !user.passwordHash ||
      user.status !== 'ACTIVE' ||
      !(await verifyPassword(dto.password, user.passwordHash))
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }
    await this.issueSession(user, response, request);
    return publicUser(user);
  }

  async refresh(request: Request, response: Response): Promise<AuthUser> {
    const oldToken = this.cookie(request, 'lumora_refresh');
    if (!oldToken) throw new UnauthorizedException();
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash: digest(oldToken) },
      include: { user: true },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException();
    }
    const token = newToken();
    const updated = await this.prisma.authSession.updateMany({
      where: {
        id: session.id,
        tokenHash: digest(oldToken),
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        tokenHash: digest(token),
        expiresAt: new Date(Date.now() + REFRESH_AGE_MS),
      },
    });
    if (updated.count !== 1) throw new UnauthorizedException();
    await this.setCookies(response, session.user.id, session.id, token);
    return publicUser(session.user);
  }

  async logout(request: Request, response: Response): Promise<{ ok: true }> {
    const token = this.cookie(request, 'lumora_refresh');
    if (token)
      await this.prisma.authSession.updateMany({
        where: { tokenHash: digest(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    this.clearCookies(response);
    return { ok: true };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ ok: true }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
    });
    if (user && user.status === 'ACTIVE') {
      const token = await this.createOneTimeToken(
        user.id,
        'PASSWORD_RESET',
        RESET_AGE_MS,
      );
      try {
        await this.mail.send(
          user.email,
          'Đặt lại mật khẩu Lumora',
          `Mở liên kết để đặt lại mật khẩu: ${this.app.APP_PUBLIC_URL}/reset-password?token=${encodeURIComponent(token)}`,
        );
      } catch (error) {
        this.logger.error('Could not send password reset email', error);
      }
    }
    return { ok: true };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ ok: true }> {
    await this.consumeToken(dto.token, 'PASSWORD_RESET', dto.password);
    return { ok: true };
  }

  async acceptInvite(dto: ResetPasswordDto): Promise<{ ok: true }> {
    await this.consumeToken(dto.token, 'STAFF_INVITE', dto.password);
    return { ok: true };
  }

  async sendStaffInvite(
    userId: string,
    email: string,
    role: 'ADMIN' | 'PHOTOGRAPHER' = 'PHOTOGRAPHER',
  ): Promise<void> {
    await this.prisma.authToken.updateMany({
      where: { userId, purpose: 'STAFF_INVITE', usedAt: null },
      data: { usedAt: new Date() },
    });
    const token = await this.createOneTimeToken(
      userId,
      'STAFF_INVITE',
      INVITE_AGE_MS,
    );
    await this.mail.send(
      email,
      'Lời mời tham gia Lumora',
      `Đặt mật khẩu tài khoản ${role === 'ADMIN' ? 'quản trị viên' : 'nhiếp ảnh gia'} tại: ${this.app.APP_PUBLIC_URL}/accept-invite?token=${encodeURIComponent(token)}`,
    );
  }

  private async consumeToken(
    token: string,
    purpose: 'PASSWORD_RESET' | 'STAFF_INVITE',
    password: string,
  ): Promise<void> {
    const record = await this.prisma.authToken.findUnique({
      where: { tokenHash: digest(token) },
    });
    if (
      !record ||
      record.purpose !== purpose ||
      record.usedAt ||
      record.expiresAt <= new Date()
    ) {
      throw new BadRequestException('Invalid or expired token');
    }
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.authToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1)
        throw new BadRequestException('Invalid or expired token');
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash, status: 'ACTIVE' },
      });
      await tx.authSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  private async createOneTimeToken(
    userId: string,
    purpose: 'PASSWORD_RESET' | 'STAFF_INVITE',
    ageMs: number,
  ): Promise<string> {
    const token = newToken();
    await this.prisma.authToken.create({
      data: {
        userId,
        tokenHash: digest(token),
        purpose,
        expiresAt: new Date(Date.now() + ageMs),
      },
    });
    return token;
  }

  private async issueSession(
    user: User,
    response: Response,
    request?: Request,
  ): Promise<void> {
    const token = newToken();
    const session = await this.prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: digest(token),
        userAgent: request?.headers['user-agent']?.slice(0, 300) ?? null,
        ipAddress: request?.ip?.slice(0, 64) ?? null,
        expiresAt: new Date(Date.now() + REFRESH_AGE_MS),
      },
    });
    await this.setCookies(response, user.id, session.id, token);
  }

  private async setCookies(
    response: Response,
    userId: string,
    sessionId: string,
    refreshToken: string,
  ): Promise<void> {
    const accessToken = await new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('lumora')
      .setAudience('lumora-web')
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(new TextEncoder().encode(this.auth.AUTH_JWT_SECRET));
    const options = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.app.NODE_ENV === 'production',
    };
    response.cookie('lumora_access', accessToken, {
      ...options,
      maxAge: ACCESS_AGE_MS,
      path: '/api/v1',
    });
    response.cookie('lumora_refresh', refreshToken, {
      ...options,
      maxAge: REFRESH_AGE_MS,
      path: '/api/v1/auth',
    });
  }

  private clearCookies(response: Response): void {
    const options = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.app.NODE_ENV === 'production',
    };
    response.clearCookie('lumora_access', { ...options, path: '/api/v1' });
    response.clearCookie('lumora_refresh', {
      ...options,
      path: '/api/v1/auth',
    });
  }

  private cookie(request: Request, name: string): string | undefined {
    return (request as Request & { cookies?: Record<string, string> })
      .cookies?.[name];
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }
}
