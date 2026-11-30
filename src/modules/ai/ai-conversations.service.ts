import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../config/app.config.js';
import { createHash, randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PrismaService } from '../database/prisma.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import type { AiRuntimeSettings } from './ai.types.js';

export const GUEST_COOKIE = 'lumora_ai_guest';
const GUEST_COOKIE_AGE_MS = 30 * 24 * 3600 * 1000;
/** A conversation idle this long is not resumed automatically. */
const RESUME_WINDOW_MS = 24 * 3600 * 1000;

export type Caller = { user?: AuthUser; guestKeyHash?: string };

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

@Injectable()
export class AiConversationsService {
  constructor(
    @Inject(appConfig.KEY) private readonly app: ConfigType<typeof appConfig>,
    private readonly prisma: PrismaService,
  ) {}

  /** Reads the caller from the session and the anonymous chat cookie. */
  caller(
    request: Request & { user?: AuthUser; cookies?: Record<string, string> },
  ): Caller {
    const raw = request.cookies?.[GUEST_COOKIE];
    return {
      user: request.user,
      guestKeyHash:
        raw && /^[A-Za-z0-9_-]{32,64}$/.test(raw) ? hash(raw) : undefined,
    };
  }

  /** Issues the anonymous cookie if the caller has neither session nor cookie. */
  ensureGuest(caller: Caller, response: Response): Caller {
    if (caller.user || caller.guestKeyHash) return caller;
    const raw = randomBytes(32).toString('base64url');
    response.cookie(GUEST_COOKIE, raw, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.app.NODE_ENV === 'production',
      maxAge: GUEST_COOKIE_AGE_MS,
      path: '/api/v1/ai',
    });
    return { guestKeyHash: hash(raw) };
  }

  private ownerWhere(caller: Caller) {
    const or = [
      ...(caller.user ? [{ userId: caller.user.id }] : []),
      ...(caller.guestKeyHash
        ? [{ userId: null, guestKeyHash: caller.guestKeyHash }]
        : []),
    ];
    return or.length ? { OR: or } : null;
  }

  /**
   * Loads a conversation the caller owns. A guest conversation is attached to
   * the account the first time its owner chats while signed in.
   */
  async owned(caller: Caller, id: string) {
    const where = this.ownerWhere(caller);
    const conversation = where
      ? await this.prisma.aiConversation.findFirst({ where: { id, ...where } })
      : null;
    if (!conversation)
      throw new NotFoundException('Không tìm thấy cuộc trò chuyện.');
    if (!conversation.userId && caller.user)
      return this.prisma.aiConversation.update({
        where: { id },
        data: { userId: caller.user.id },
      });
    return conversation;
  }

  async create(caller: Caller, settings: AiRuntimeSettings) {
    return this.prisma.aiConversation.create({
      data: {
        userId: caller.user?.id ?? null,
        guestKeyHash: caller.user ? null : (caller.guestKeyHash ?? null),
        provider: settings.provider,
        model: settings.model,
        promptVersionId: settings.activePromptVersionId,
      },
    });
  }

  async current(caller: Caller) {
    const where = this.ownerWhere(caller);
    if (!where) return null;
    return this.prisma.aiConversation.findFirst({
      where: {
        ...where,
        status: 'ACTIVE',
        lastMessageAt: { gt: new Date(Date.now() - RESUME_WINDOW_MS) },
      },
      orderBy: { lastMessageAt: 'desc' },
    });
  }

  /** Messages for the widget: only what the customer saw. */
  async history(conversationId: string, limit: number) {
    const rows = await this.prisma.aiMessage.findMany({
      where: { conversationId, role: { in: ['USER', 'ASSISTANT'] } },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        role: true,
        content: true,
        uiBlocks: true,
        quickReplies: true,
        errorCode: true,
        createdAt: true,
      },
    });
    return rows.reverse();
  }

  view(conversation: {
    id: string;
    status: string;
    createdAt: Date;
    userId: string | null;
  }) {
    return {
      id: conversation.id,
      status: conversation.status,
      signedIn: Boolean(conversation.userId),
      createdAt: conversation.createdAt,
    };
  }
}
