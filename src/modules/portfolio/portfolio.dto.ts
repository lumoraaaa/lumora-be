import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreatePortfolioDto {
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(80)
  slug!: string;
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  title!: string;
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;
  @IsOptional()
  @IsUUID()
  photographerId?: string | null;
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdatePortfolioDto extends PartialType(CreatePortfolioDto) {}

export const PORTFOLIO_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'HIDDEN',
] as const;
export type PortfolioStatusValue = (typeof PORTFOLIO_STATUSES)[number];

export class PortfolioStatusDto {
  @IsIn(['DRAFT', 'APPROVED', 'REJECTED', 'HIDDEN'])
  status!: 'DRAFT' | 'APPROVED' | 'REJECTED' | 'HIDDEN';
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class PortfolioCoverDto {
  @IsOptional()
  @IsUUID()
  photoId?: string | null;
}

export class ReorderPortfolioPhotosDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  photoIds!: string[];
}

export class PortfolioQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
  @IsOptional()
  @IsIn(PORTFOLIO_STATUSES)
  status?: PortfolioStatusValue;
  @IsOptional()
  @IsIn(['title', 'status', 'createdAt', 'sortOrder'])
  sort?: 'title' | 'status' | 'createdAt' | 'sortOrder';
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'asc';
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
  perPage = 12;
}

export class StartPhotoUploadDto {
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

export class UpdatePortfolioPhotoDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  alt?: string;
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}
