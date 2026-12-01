import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { SCOPE_LEVELS, type ScopeLevel } from './orchestrator/scope.js';

export const AI_MESSAGE_MAX_LENGTH = 1000;

export class SendAiMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(AI_MESSAGE_MAX_LENGTH)
  text!: string;
}

export class AiMessagesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class UpdateAiSettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() guestEnabled?: boolean;
  @IsOptional() @IsIn(['anthropic', 'openai', 'fake']) provider?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9.\-_]{1,99}$/)
  model?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1) temperature?: number;
  @IsOptional() @IsInt() @Min(100) @Max(4000) maxOutputTokens?: number;
  @IsOptional() @IsInt() @Min(1) @Max(12) maxToolCallsPerTurn?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8) maxModelCallsPerTurn?: number;
  @IsOptional() @IsInt() @Min(5) @Max(200) maxUserTurns?: number;
  @IsOptional() @IsInt() @Min(4000) @Max(90000) maxContextTokens?: number;
  @IsOptional() @IsInt() @Min(7) @Max(365) maxLookaheadDays?: number;
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  dailyBudgetMicroUsd?: number;
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  conversationBudgetMicroUsd?: number;
  @IsOptional() @IsObject() modelPricing?: Record<string, unknown>;
  @IsOptional() @IsInt() @Min(1) @Max(10) ragTopK?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(1) ragMinScore?: number;
  @IsOptional() @IsInt() @Min(300) @Max(6000) ragMaxContextTokens?: number;
  @IsOptional() @IsBoolean() ragHybrid?: boolean;
  @IsOptional() @IsIn(SCOPE_LEVELS) scopeStrictness?: ScopeLevel;
}
