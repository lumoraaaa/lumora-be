import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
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

export class CreateArticleDto {
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(100)
  slug!: string;
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  title!: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  excerpt?: string;
  @IsOptional()
  @IsObject()
  content?: Record<string, unknown>;
  @IsOptional()
  @IsUUID()
  coverAssetId?: string | null;
}
export class UpdateArticleDto extends PartialType(CreateArticleDto) {}

export class ArticleStatusDto {
  @IsIn(['DRAFT', 'PUBLISHED', 'ARCHIVED'])
  status!: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
}

export class ArticleQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED', 'ARCHIVED'])
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  @IsOptional()
  @IsIn(['title', 'status', 'createdAt', 'publishedAt'])
  sort?: 'title' | 'status' | 'createdAt' | 'publishedAt';
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'desc';
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  perPage = 10;
}

export class ArticleUploadDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileName!: string;
  @IsIn(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
  contentType!: string;
  @IsInt()
  @Min(1)
  @Max(10 * 1024 * 1024)
  sizeBytes!: number;
}
