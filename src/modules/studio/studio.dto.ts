import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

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
  @IsString()
  @MaxLength(3000)
  depositPolicy?: string;
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  reschedulePolicy?: string;
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  cancellationPolicy?: string;
}
