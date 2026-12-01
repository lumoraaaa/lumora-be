import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { aiConfig } from '../../config/ai.config.js';
import { appConfig } from '../../config/app.config.js';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AiRuntimeSettings } from './ai.types.js';
import { AnthropicProvider } from './providers/anthropic.provider.js';
import { FakeProvider } from './providers/fake.provider.js';
import type { LlmProvider } from './providers/llm-provider.js';
import { OpenAiProvider } from './providers/openai.provider.js';
import {
  DEFAULT_MODEL_PRICES,
  PROVIDER_MODELS,
  readModelPrices,
  type ChatProviderId,
} from './providers/pricing.js';
import type { UpdateAiSettingsDto } from './ai.dto.js';
import { readScopeLevel } from './orchestrator/scope.js';

const PROVIDERS: ChatProviderId[] = ['anthropic', 'openai', 'fake'];

@Injectable()
export class AiSettingsService {
  private readonly providers: Record<string, LlmProvider>;

  constructor(
    @Inject(aiConfig.KEY) private readonly ai: ConfigType<typeof aiConfig>,
    @Inject(appConfig.KEY) private readonly app: ConfigType<typeof appConfig>,
    private readonly prisma: PrismaService,
  ) {
    this.providers = {
      anthropic: new AnthropicProvider(
        this.ai.AI_ANTHROPIC_API_KEY,
        this.ai.AI_ANTHROPIC_BASE_URL,
      ),
      openai: new OpenAiProvider(
        this.ai.AI_OPENAI_API_KEY,
        this.ai.AI_OPENAI_BASE_URL,
      ),
      fake: new FakeProvider(),
    };
  }

  /** Lets tests swap a provider, e.g. a scripted FakeProvider. */
  setProvider(id: string, provider: LlmProvider) {
    this.providers[id] = provider;
  }

  provider(id: string): LlmProvider | null {
    if (id === 'fake' && this.app.NODE_ENV === 'production') return null;
    return this.providers[id] ?? null;
  }

  /** Effective settings: the env switch must be on and the admin switch not off. */
  async get(): Promise<AiRuntimeSettings> {
    const row = await this.prisma.aiSettings.findUnique({
      where: { id: 'lumora' },
    });
    return {
      enabled: this.ai.AI_CHAT_ENABLED && (row?.enabled ?? true),
      guestEnabled: row?.guestEnabled ?? true,
      provider: row?.provider ?? this.ai.AI_CHAT_PROVIDER,
      model: row?.model ?? this.defaultModel(this.ai.AI_CHAT_PROVIDER),
      temperature: row?.temperature ?? 0.3,
      maxOutputTokens: row?.maxOutputTokens ?? 700,
      maxToolCallsPerTurn: row?.maxToolCallsPerTurn ?? 6,
      maxModelCallsPerTurn: row?.maxModelCallsPerTurn ?? 5,
      maxUserTurns: row?.maxUserTurns ?? 40,
      maxContextTokens: row?.maxContextTokens ?? 32_000,
      maxLookaheadDays: row?.maxLookaheadDays ?? 60,
      dailyBudgetMicroUsd: row?.dailyBudgetMicroUsd ?? 5_000_000,
      conversationBudgetMicroUsd: row?.conversationBudgetMicroUsd ?? 100_000,
      modelPricing: row?.modelPricing ?? null,
      activePromptVersionId: row?.activePromptVersionId ?? null,
      ragTopK: row?.ragTopK ?? 5,
      ragMinScore: row?.ragMinScore ?? 0.3,
      ragMaxContextTokens: row?.ragMaxContextTokens ?? 1800,
      ragHybrid: row?.ragHybrid ?? true,
      scopeStrictness: readScopeLevel(row?.scopeStrictness),
    };
  }

  /** Admin view: never includes API keys, only whether each is configured. */
  async adminView() {
    const settings = await this.get();
    const row = await this.prisma.aiSettings.findUnique({
      where: { id: 'lumora' },
    });
    return {
      ...settings,
      adminEnabled: row?.enabled ?? true,
      envEnabled: this.ai.AI_CHAT_ENABLED,
      modelPricing: readModelPrices(settings.modelPricing),
      defaultModelPricing: DEFAULT_MODEL_PRICES,
      providers: PROVIDERS.filter((id) => this.provider(id)).map((id) => ({
        id,
        configured: this.provider(id)!.configured,
        defaultModel: this.defaultModel(id),
        models: PROVIDER_MODELS[id].models,
      })),
      updatedAt: row?.updatedAt ?? null,
    };
  }

  /** The env model applies to the env provider; others use their own default. */
  defaultModel(provider: string): string {
    if (provider === this.ai.AI_CHAT_PROVIDER && this.ai.AI_CHAT_MODEL)
      return this.ai.AI_CHAT_MODEL;
    return (
      PROVIDER_MODELS[provider as ChatProviderId]?.defaultModel ??
      PROVIDER_MODELS.anthropic.defaultModel
    );
  }

  async update(userId: string, dto: UpdateAiSettingsDto) {
    if (dto.provider !== undefined && !this.provider(dto.provider))
      throw new BadRequestException('Nhà cung cấp AI không khả dụng.');
    // Switching provider without naming a model must not keep the old
    // vendor's model id (e.g. a Claude model sent to OpenAI).
    if (dto.provider !== undefined && dto.model === undefined) {
      const current = await this.get();
      if (current.provider !== dto.provider)
        dto = { ...dto, model: this.defaultModel(dto.provider) };
    }
    if (dto.modelPricing !== undefined) {
      const prices = dto.modelPricing as Record<string, unknown>;
      if (!prices || typeof prices !== 'object' || Array.isArray(prices))
        throw new BadRequestException('Bảng giá model không hợp lệ.');
    }
    const { modelPricing, ...rest } = dto;
    const data = {
      ...rest,
      ...(modelPricing !== undefined
        ? { modelPricing: modelPricing as Prisma.InputJsonValue }
        : {}),
      updatedById: userId,
    };
    await this.prisma.aiSettings.upsert({
      where: { id: 'lumora' },
      create: { id: 'lumora', ...data },
      update: data,
    });
    return this.adminView();
  }
}
