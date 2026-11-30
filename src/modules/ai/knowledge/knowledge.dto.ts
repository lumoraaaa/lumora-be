import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { AdminTableQueryDto } from '../../admin-table.dto.js';

export const KNOWLEDGE_CONTENT_MAX = 100_000;
/** A relative path on the website or an absolute http(s) URL. */
const SOURCE_URL = /^(\/(?!\/)[^\s]*|https?:\/\/[^\s]+)$/;

export class KnowledgeDocumentQueryDto extends AdminTableQueryDto {
  /** Index status of the latest version. */
  @IsOptional()
  @IsIn([
    'NOT_INDEXED',
    'PENDING',
    'PROCESSING',
    'INDEXED',
    'FAILED',
    'SUPERSEDED',
  ])
  state?: string;
}

export class CreateKnowledgeDocumentDto {
  @IsString() @MinLength(3) @MaxLength(200) title!: string;
  @IsUUID() categoryId!: string;
  @IsString() @MinLength(10) @MaxLength(KNOWLEDGE_CONTENT_MAX) content!: string;
  @IsOptional() @IsIn(['MANUAL', 'FAQ', 'FILE']) sourceType?:
    'MANUAL' | 'FAQ' | 'FILE';
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(SOURCE_URL, {
    message: 'Nguồn phải là đường dẫn bắt đầu bằng / hoặc URL http(s).',
  })
  sourceUrl?: string;
  @IsOptional() @IsBoolean() sourcePublic?: boolean;
  @IsOptional() @IsString() @Matches(/^[a-z]{2}$/) language?: string;
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
  /** Publish right away (and index); otherwise saved as a draft. */
  @IsOptional() @IsBoolean() publish?: boolean;
}

export class UpdateKnowledgeDocumentDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(200) title?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(KNOWLEDGE_CONTENT_MAX)
  content?: string;
  @IsOptional() @IsIn(['MANUAL', 'FAQ', 'FILE']) sourceType?:
    'MANUAL' | 'FAQ' | 'FILE';
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(SOURCE_URL, {
    message: 'Nguồn phải là đường dẫn bắt đầu bằng / hoặc URL http(s).',
  })
  sourceUrl?: string | null;
  @IsOptional() @IsBoolean() sourcePublic?: boolean;
  @IsOptional() @IsString() @Matches(/^[a-z]{2}$/) language?: string;
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
  @IsOptional() @IsBoolean() publish?: boolean;
}

export class KnowledgeStatusDto {
  @IsIn(['DRAFT', 'PUBLISHED', 'DISABLED']) status!:
    'DRAFT' | 'PUBLISHED' | 'DISABLED';
}

export class RetrievalTestDto {
  @IsString() @MinLength(2) @MaxLength(500) query!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) topK?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-1)
  @Max(1)
  minScore?: number;
  @IsOptional() @IsString() @MaxLength(80) categorySlug?: string;
  @IsOptional() @IsBoolean() hybrid?: boolean;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(200)
  @Max(8000)
  maxContextTokens?: number;
  /** Earlier user message, to test follow-up questions. */
  @IsOptional() @IsString() @MaxLength(500) previousMessage?: string;
}

export class KnowledgeStatsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days = 30;
}
