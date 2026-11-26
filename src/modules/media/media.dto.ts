import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const mediaSources = [
  'LIBRARY',
  'PORTFOLIO',
  'SHOOT',
  'ARTICLE',
] as const;
export type MediaSource = (typeof mediaSources)[number];

export class MediaQueryDto {
  @IsOptional() @IsIn(mediaSources) source: MediaSource = 'LIBRARY';
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional()
  @IsIn(['createdAt', 'originalName', 'sizeBytes'])
  sort: 'createdAt' | 'originalName' | 'sizeBytes' = 'createdAt';
  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'desc';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(48) perPage = 24;
}

export class MediaUploadDto {
  @IsString() @MinLength(1) @MaxLength(255) fileName!: string;
  @IsIn(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
  contentType!: string;
  @IsInt() @Min(1) @Max(10 * 1024 * 1024) sizeBytes!: number;
}

export class MediaUpdateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(150) title?: string;
  @IsOptional() @IsString() @MaxLength(300) alt?: string;
}
