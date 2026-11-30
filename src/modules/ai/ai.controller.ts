import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  CurrentUser,
  OptionalAuth,
  Public,
  Roles,
} from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { AiConversationsService } from './ai-conversations.service.js';
import { AiLimitsService } from './ai-limits.service.js';
import { AiSettingsService } from './ai-settings.service.js';
import {
  AiMessagesQueryDto,
  SendAiMessageDto,
  UpdateAiSettingsDto,
} from './ai.dto.js';
import { ChatOrchestrator } from './orchestrator/chat-orchestrator.service.js';
import { streamTurn } from './orchestrator/sse.js';

type AiRequest = Request & {
  user?: AuthUser;
  cookies?: Record<string, string>;
};

const SUGGESTED_PROMPTS = [
  'Tư vấn giúp mình gói chụp gia đình',
  'Cuối tuần này còn lịch trống không?',
  'Gói chụp chân dung khoảng 2 triệu',
  'Studio ở đâu và mở cửa giờ nào?',
];

const tooMany = () =>
  new HttpException(
    'Bạn gửi hơi nhanh. Vui lòng thử lại sau ít phút.',
    HttpStatus.TOO_MANY_REQUESTS,
  );

@ApiTags('ai')
@Controller('ai')
export class AiController {
  /** Running turns on this instance, so a customer can stop one. */
  private readonly running = new Map<string, AbortController>();

  constructor(
    private readonly conversations: AiConversationsService,
    private readonly orchestrator: ChatOrchestrator,
    private readonly settings: AiSettingsService,
    private readonly limits: AiLimitsService,
  ) {}

  @Public()
  @Get('status')
  async status() {
    const settings = await this.settings.get();
    const provider = this.settings.provider(settings.provider);
    return {
      enabled: settings.enabled && Boolean(provider?.configured),
      guestEnabled: settings.guestEnabled,
      greeting:
        'Chào bạn, mình là trợ lý của Lumora. Mình có thể giúp bạn chọn gói chụp, xem lịch trống và giải đáp thông tin studio.',
      suggestedPrompts: SUGGESTED_PROMPTS,
    };
  }

  private assertCaller(user: AuthUser | undefined) {
    // Photographers use the staff workspace; the assistant serves customers.
    if (user?.role === 'PHOTOGRAPHER')
      throw new ForbiddenException('Trợ lý dành cho khách hàng.');
  }

  @OptionalAuth()
  @Post('conversations')
  async create(
    @Req() request: AiRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertCaller(request.user);
    const settings = await this.settings.get();
    if (!request.user && !settings.guestEnabled)
      throw new ForbiddenException(
        'Vui lòng đăng nhập để trò chuyện với trợ lý.',
      );
    const caller = this.conversations.ensureGuest(
      this.conversations.caller(request),
      response,
    );
    const allowed = await this.limits.hit([
      {
        key: `new:ip:${request.ip ?? 'unknown'}`,
        limit: 20,
        windowSeconds: 3600,
      },
      {
        key: `new:c:${caller.user?.id ?? caller.guestKeyHash}`,
        limit: 10,
        windowSeconds: 3600,
      },
    ]);
    if (!allowed) throw tooMany();
    const conversation = await this.conversations.create(caller, settings);
    return {
      conversation: this.conversations.view(conversation),
      messages: [],
    };
  }

  @OptionalAuth()
  @Get('conversations/current')
  async current(@Req() request: AiRequest) {
    this.assertCaller(request.user);
    const caller = this.conversations.caller(request);
    const found = await this.conversations.current(caller);
    if (!found) return { conversation: null, messages: [] };
    const conversation = await this.conversations.owned(caller, found.id);
    return {
      conversation: this.conversations.view(conversation),
      messages: await this.conversations.history(conversation.id, 50),
    };
  }

  @OptionalAuth()
  @Get('conversations/:id/messages')
  async messages(
    @Req() request: AiRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: AiMessagesQueryDto,
  ) {
    this.assertCaller(request.user);
    const conversation = await this.conversations.owned(
      this.conversations.caller(request),
      id,
    );
    return {
      conversation: this.conversations.view(conversation),
      messages: await this.conversations.history(conversation.id, query.limit),
    };
  }

  @OptionalAuth()
  @Post('conversations/:id/stop')
  @HttpCode(200)
  async stop(
    @Req() request: AiRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.assertCaller(request.user);
    await this.conversations.owned(this.conversations.caller(request), id);
    this.running.get(id)?.abort();
    return { stopped: this.running.has(id) };
  }

  /**
   * Streams one assistant turn as Server-Sent Events. POST (not EventSource)
   * because the message travels in the body; the Origin check in main.ts
   * applies as for any write request.
   */
  @OptionalAuth()
  @Post('conversations/:id/messages')
  async send(
    @Req() request: AiRequest,
    @Res() response: Response,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendAiMessageDto,
  ) {
    this.assertCaller(request.user);
    // Drop control characters (keep tab and newlines) before the text reaches the model.
    const text = [...dto.text]
      .filter((char) => {
        const code = char.charCodeAt(0);
        return (
          code === 9 ||
          code === 10 ||
          code === 13 ||
          (code >= 32 && code !== 127)
        );
      })
      .join('')
      .trim();
    if (!text)
      throw new HttpException('Tin nhắn trống.', HttpStatus.BAD_REQUEST);
    const caller = this.conversations.caller(request);
    const conversation = await this.conversations.owned(caller, id);
    const allowed = await this.limits.hit([
      {
        key: `msg:ip:${request.ip ?? 'unknown'}`,
        limit: 30,
        windowSeconds: 600,
      },
      {
        key: `msg:ip:${request.ip ?? 'unknown'}`,
        limit: 300,
        windowSeconds: 86_400,
      },
      {
        key: `msg:c:${caller.user?.id ?? caller.guestKeyHash}`,
        limit: 20,
        windowSeconds: 600,
      },
      {
        key: `msg:c:${caller.user?.id ?? caller.guestKeyHash}`,
        limit: 150,
        windowSeconds: 86_400,
      },
    ]);
    if (!allowed) throw tooMany();
    const lock = await this.limits.acquireTurn(id);
    if (!lock)
      throw new HttpException(
        'Trợ lý đang trả lời tin nhắn trước. Vui lòng đợi một chút.',
        HttpStatus.CONFLICT,
      );

    const controller = new AbortController();
    this.running.set(id, controller);
    await streamTurn(
      response,
      controller,
      (emit) =>
        this.orchestrator.runTurn({
          conversation,
          user: request.user,
          text,
          emit,
          signal: controller.signal,
        }),
      async () => ({
        type: 'error',
        code: 'INTERNAL',
        message: 'Trợ lý đang gặp sự cố. Vui lòng thử lại sau.',
        fallback: await this.orchestrator.fallbackBlocks(),
      }),
      async () => {
        this.running.delete(id);
        await this.limits.releaseTurn(id, lock);
      },
    );
  }
}

@ApiTags('ai-admin')
@Controller('admin/ai')
@Roles('ADMIN')
export class AdminAiController {
  constructor(
    private readonly settings: AiSettingsService,
    private readonly limits: AiLimitsService,
  ) {}

  @Get('settings')
  async get() {
    return {
      ...(await this.settings.adminView()),
      spentTodayMicroUsd: await this.limits.spentToday(),
    };
  }

  @Patch('settings')
  async update(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateAiSettingsDto,
  ) {
    return {
      ...(await this.settings.update(user.id, dto)),
      spentTodayMicroUsd: await this.limits.spentToday(),
    };
  }
}
