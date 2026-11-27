import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateCategoryDto {
  @IsString()
  @Matches(slugPattern)
  @MaxLength(80)
  slug!: string;
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

export class CreatePackageDto {
  @IsString()
  categoryId!: string;
  @IsString()
  @Matches(slugPattern)
  @MaxLength(80)
  slug!: string;
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name!: string;
  @IsOptional()
  @IsString()
  @MaxLength(300)
  summary?: string;
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;
  @IsInt()
  @Min(1)
  priceVnd!: number;
  @IsInt()
  @Min(15)
  @Max(1440)
  durationMinutes!: number;
  @IsInt()
  @Min(1)
  @Max(10000)
  deliveredPhotoCount!: number;
  @IsInt()
  @Min(0)
  @Max(10000)
  editedPhotoCount!: number;
  @IsInt()
  @Min(0)
  @Max(100)
  depositPercent!: number;
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  deliveryDays?: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  styleTags?: string[];
  @IsOptional()
  @IsUrl()
  coverImageUrl?: string;
  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED', 'ARCHIVED'])
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
}

export class UpdatePackageDto extends PartialType(CreatePackageDto) {}

export class CreateAddOnDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name!: string;
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  priceVnd!: number;
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateAddOnDto extends PartialType(CreateAddOnDto) {}

export class ListPackagesDto {
  @IsOptional()
  @IsString()
  category?: string;
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPrice?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPrice?: number;
}
