import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { CHECKLIST_STAGES } from './checklist-template.js';

export class UpdateBriefDto {
  @IsString() @MaxLength(5000) brief!: string;
}

export class CreateChecklistItemDto {
  @IsString() @MinLength(2) @MaxLength(200) title!: string;
  @IsOptional()
  @IsIn(CHECKLIST_STAGES)
  stage?: (typeof CHECKLIST_STAGES)[number];
}

export class UpdateChecklistItemDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) title?: string;
  @IsOptional() @IsBoolean() isDone?: boolean;
  @IsOptional()
  @IsIn(CHECKLIST_STAGES)
  stage?: (typeof CHECKLIST_STAGES)[number];
}

export class CreateMessageDto {
  @IsString() @MinLength(1) @MaxLength(3000) body!: string;
  @IsOptional() @IsBoolean() internal?: boolean;
}

export class SubmitSelectionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @IsUUID('all', { each: true })
  photoIds!: string[];
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class CustomerRevisionDto {
  @IsString() @MinLength(2) @MaxLength(2000) note!: string;
}

export class CustomerAlbumQueryDto {
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(24) perPage = 12;
}
