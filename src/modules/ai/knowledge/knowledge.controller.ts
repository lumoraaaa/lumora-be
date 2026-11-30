import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../../auth/auth.decorators.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AiLimitsService } from '../ai-limits.service.js';
import { AiSettingsService } from '../ai-settings.service.js';
import { SendAiMessageDto } from '../ai.dto.js';
import { ChatOrchestrator } from '../orchestrator/chat-orchestrator.service.js';
import { streamTurn } from '../orchestrator/sse.js';
import { EmbeddingService } from './embeddings/embedding.service.js';
import { KnowledgeDocumentsService } from './knowledge-documents.service.js';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service.js';
import { KnowledgeStatsService } from './knowledge-stats.service.js';
import { KnowledgeSyncService } from './knowledge-sync.service.js';
import {
  CreateKnowledgeDocumentDto,
  KnowledgeDocumentQueryDto,
  KnowledgeStatsQueryDto,
  KnowledgeStatusDto,
  RetrievalTestDto,
  UpdateKnowledgeDocumentDto,
} from './knowledge.dto.js';

@ApiTags('ai-knowledge')
@Controller('admin/ai/knowledge')
@Roles('ADMIN')
export class KnowledgeAdminController {
  constructor(
    private readonly documents: KnowledgeDocumentsService,
    private readonly sync: KnowledgeSyncService,
    private readonly retrieval: KnowledgeRetrievalService,
    private readonly stats: KnowledgeStatsService,
    private readonly embeddings: EmbeddingService,
    private readonly settings: AiSettingsService,
  ) {}

  @Get('categories')
  categories() {
    return this.documents.categories();
  }

  @Get('documents')
  list(@Query() query: KnowledgeDocumentQueryDto) {
    return this.documents.list(query);
  }

  @Post('documents')
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateKnowledgeDocumentDto,
  ) {
    return this.documents.create(user.id, dto);
  }

  @Get('documents/:id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.detail(id);
  }

  @Get('documents/:id/versions/:versionId')
  version(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    return this.documents.version(id, versionId);
  }

  @Patch('documents/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateKnowledgeDocumentDto,
  ) {
    return this.documents.update(user.id, id, dto);
  }

  @Patch('documents/:id/status')
  status(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: KnowledgeStatusDto,
  ) {
    return this.documents.setStatus(user.id, id, dto.status);
  }

  @Post('documents/:id/reindex')
  @HttpCode(200)
  reindex(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.reindex(id);
  }

  @Delete('documents/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.remove(id);
  }

  @Post('sync-website')
  @HttpCode(200)
  syncWebsite(@CurrentUser() user: AuthUser) {
    return this.sync.syncWebsite(user.id);
  }

  /** Queues documents indexed with another embedding model, missing or failed. */
  @Post('reindex-all')
  @HttpCode(200)
  reindexAll() {
    const { model, dimensions } = this.embeddings.describe();
    return this.documents.reindexAll(model, dimensions);
  }

  /** Retrieval playground: what the assistant would receive for a query. */
  @Post('search')
  @HttpCode(200)
  async search(@Body() dto: RetrievalTestDto) {
    const settings = await this.settings.get();
    const options = {
      query: dto.query,
      topK: dto.topK ?? settings.ragTopK,
      minScore: dto.minScore ?? settings.ragMinScore,
      hybrid: dto.hybrid ?? settings.ragHybrid,
      maxContextTokens: dto.maxContextTokens ?? settings.ragMaxContextTokens,
      categorySlug: dto.categorySlug || null,
      history: dto.previousMessage ? [dto.previousMessage] : [],
      source: 'PLAYGROUND' as const,
    };
    const result = await this.retrieval.search(options);
    return {
      ...result,
      options,
      embedding: {
        ...this.embeddings.describe(),
        tokens: result.embedding.tokens,
      },
    };
  }

  @Get('stats')
  overview(@Query() query: KnowledgeStatsQueryDto) {
    return this.stats.overview(query.days);
  }
}

/**
 * Answer playground: runs the real assistant pipeline (prompt, tools,
 * retrieval, citations) in a conversation marked PLAYGROUND so it is kept
 * out of customer metrics.
 */
@ApiTags('ai-playground')
@Controller('admin/ai/playground')
@Roles('ADMIN')
export class AiPlaygroundController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AiSettingsService,
    private readonly orchestrator: ChatOrchestrator,
    private readonly limits: AiLimitsService,
  ) {}

  @Post('conversations')
  async create(@CurrentUser() user: AuthUser) {
    const settings = await this.settings.get();
    const conversation = await this.prisma.aiConversation.create({
      data: {
        userId: user.id,
        channel: 'PLAYGROUND',
        provider: settings.provider,
        model: settings.model,
        promptVersionId: settings.activePromptVersionId,
      },
    });
    return { id: conversation.id };
  }

  private async owned(user: AuthUser, id: string) {
    const conversation = await this.prisma.aiConversation.findFirst({
      where: { id, userId: user.id, channel: 'PLAYGROUND' },
    });
    if (!conversation)
      throw new NotFoundException('Không tìm thấy phiên thử nghiệm.');
    return conversation;
  }

  @Post('conversations/:id/messages')
  async send(
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendAiMessageDto,
  ) {
    const conversation = await this.owned(user, id);
    const lock = await this.limits.acquireTurn(id);
    if (!lock)
      throw new HttpException('Lượt trước chưa xong.', HttpStatus.CONFLICT);
    const controller = new AbortController();
    await streamTurn(
      response,
      controller,
      (emit) =>
        this.orchestrator.runTurn({
          conversation,
          user,
          text: dto.text.trim(),
          emit,
          signal: controller.signal,
        }),
      async () => ({
        type: 'error',
        code: 'INTERNAL',
        message: 'Lượt thử nghiệm gặp lỗi.',
      }),
      () => this.limits.releaseTurn(id, lock),
    );
  }

  /** Tool calls and retrievals of the latest reply, for inspection. */
  @Get('conversations/:id/trace')
  async trace(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.owned(user, id);
    const message = await this.prisma.aiMessage.findFirst({
      where: { conversationId: id, role: 'ASSISTANT' },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        content: true,
        uiBlocks: true,
        groundingFlags: true,
        errorCode: true,
        latencyMs: true,
        inputTokens: true,
        outputTokens: true,
        costMicroUsd: true,
        model: true,
        createdAt: true,
      },
    });
    if (!message) return { message: null, toolCalls: [], retrievals: [] };
    const [toolCalls, retrievals] = await Promise.all([
      this.prisma.aiToolCall.findMany({
        where: { conversationId: id, messageId: message.id },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          input: true,
          output: true,
          status: true,
          errorCode: true,
          durationMs: true,
        },
      }),
      this.prisma.aiRetrievalLog.findMany({
        where: {
          conversationId: id,
          createdAt: { gte: new Date(message.createdAt.getTime() - 120_000) },
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          query: true,
          searchQuery: true,
          resultCount: true,
          topScore: true,
          latencyMs: true,
          results: true,
          categorySlug: true,
        },
      }),
    ]);
    return { message, toolCalls, retrievals };
  }
}
