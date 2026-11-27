import { Type } from 'class-transformer';
import {
  IsEnum,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ReviewStatus,
  SupportTicketCategory,
  SupportTicketStatus,
} from '../../generated/prisma/enums.js';

export class PageQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) perPage = 10;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(30) sort?: string;
  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'desc';
}

export class ReviewQueryDto extends PageQueryDto {
  @IsOptional() @IsEnum(ReviewStatus) status?: ReviewStatus;
  @IsOptional() @IsUUID() bookingId?: string;
}

export class CreateReviewDto {
  @IsUUID() bookingId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsString() @MinLength(10) @MaxLength(2000) body!: string;
}

export class ModerateReviewDto {
  @IsEnum(ReviewStatus) status!: ReviewStatus;
  @IsOptional() @IsString() @MaxLength(2000) adminResponse?: string;
}

export class SupportQueryDto extends PageQueryDto {
  @IsOptional() @IsEnum(SupportTicketStatus) status?: SupportTicketStatus;
  @IsOptional() @IsEnum(SupportTicketCategory) category?: SupportTicketCategory;
}

export class CreateTicketDto {
  @IsOptional() @IsUUID() bookingId?: string;
  @IsString() @MinLength(4) @MaxLength(120) subject!: string;
  @IsEnum(SupportTicketCategory) category!: SupportTicketCategory;
  @IsString() @MinLength(10) @MaxLength(5000) body!: string;
}

export class TicketMessageDto {
  @IsString() @MinLength(2) @MaxLength(5000) body!: string;
  @IsOptional() @IsBoolean() internal?: boolean;
}

export class UpdateTicketDto {
  @IsOptional() @IsEnum(SupportTicketStatus) status?: SupportTicketStatus;
  @IsOptional() @IsEnum(SupportTicketCategory) category?: SupportTicketCategory;
}
