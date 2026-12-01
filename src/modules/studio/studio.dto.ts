import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsObject,
  IsInt,
  IsUUID,
  Matches,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
  Min,
  Max,
  ArrayMinSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CancellationTierDto {
  @IsInt()
  @Min(0)
  @Max(1440)
  minHoursBefore!: number;
  @IsInt()
  @Min(0)
  @Max(100)
  refundPercent!: number;
}

export class StudioBranchDto {
  @IsUUID('4')
  id!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Matches(/\S/)
  @Matches(/^[^<>]*$/)
  name!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  @Matches(/\S/)
  @Matches(/^[^<>]*$/)
  address!: string;
}

export class UpdateStudioDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(200)
  tagline?: string;
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  introduction?: string;
  @IsOptional()
  @IsUrl()
  logoUrl?: string;
  @IsOptional()
  @IsUrl()
  bannerUrl?: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique((branch: StudioBranchDto) => branch.id)
  @ValidateNested({ each: true })
  @Type(() => StudioBranchDto)
  branches?: StudioBranchDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  serviceAreas?: string[];
  @IsOptional()
  @IsEmail()
  contactEmail?: string;
  @IsOptional()
  @IsString()
  @MaxLength(30)
  contactPhone?: string;
  @IsOptional()
  @IsObject()
  openingHours?: Record<string, unknown>;
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(180)
  bookingBufferMinutes?: number;
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  rescheduleCutoffHours?: number;
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  paymentPolicy?: string;
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  reschedulePolicy?: string;
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  cancellationPolicy?: string;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => CancellationTierDto)
  cancellationTiers?: CancellationTierDto[];
}
