import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateBookingDto {
  @IsUUID()
  packageId!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  addOnIds?: string[];

  @IsISO8601()
  startAt!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(250)
  location!: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  note?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;
}

export class CustomerBookingQueryDto {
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

export class CancelBookingDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}

export class RequestRescheduleDto {
  @IsISO8601()
  requestedStartAt!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}

export class DecideRescheduleDto {
  @IsString()
  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}
