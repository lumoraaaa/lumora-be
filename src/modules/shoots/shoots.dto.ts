import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  Matches,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class WeeklySlotDto {
  @IsInt() @Min(0) @Max(6) weekday!: number;
  @IsInt() @Min(0) @Max(1439) startMinute!: number;
  @IsInt() @Min(1) @Max(1439) endMinute!: number;
}

export class ReplaceWeeklyHoursDto {
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => WeeklySlotDto)
  slots!: WeeklySlotDto[];
}

export class CreateTimeBlockDto {
  @IsOptional() @IsIn(['PERSONAL', 'DAY_OFF']) kind?: 'PERSONAL' | 'DAY_OFF';
  @IsISO8601() startAt!: string;
  @IsISO8601() endAt!: string;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class CreateShootDto {
  @IsUUID() photographerId!: string;
  @IsOptional() @IsUUID() packageId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  addOnIds?: string[];
  @IsString() @MinLength(2) @MaxLength(100) customerName!: string;
  @IsOptional() @IsEmail() customerEmail?: string;
  @IsOptional()
  @Matches(/^\+?[0-9 .-]{8,20}$/, { message: 'Số điện thoại không hợp lệ.' })
  customerPhone?: string;
  @IsString() @MinLength(2) @MaxLength(250) location!: string;
  @IsOptional() @IsString() @MaxLength(3000) note?: string;
  @IsISO8601() startAt!: string;
  @IsISO8601() endAt!: string;
}

export class ShootStatusDto {
  @IsIn([
    'CONFIRMED',
    'IN_PROGRESS',
    'SHOT',
    'PHOTO_SELECTION',
    'EDITING',
    'DELIVERED',
    'COMPLETED',
    'CANCELLED',
  ])
  status!:
    | 'CONFIRMED'
    | 'IN_PROGRESS'
    | 'SHOT'
    | 'PHOTO_SELECTION'
    | 'EDITING'
    | 'DELIVERED'
    | 'COMPLETED'
    | 'CANCELLED';
}

export class ReassignPhotographerDto {
  @IsUUID() photographerId!: string;
  @IsString() @MinLength(2) @MaxLength(500) reason!: string;
}

export class ShootPhotoUploadDto {
  @IsString() @MinLength(1) @MaxLength(255) fileName!: string;
  @IsIn(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
  contentType!: string;
  @IsInt() @Min(1) @Max(10 * 1024 * 1024) sizeBytes!: number;
  @IsIn(['PREVIEW', 'FINAL']) kind!: 'PREVIEW' | 'FINAL';
}

export class RevisionDto {
  @IsString() @MinLength(2) @MaxLength(2000) note!: string;
}

const SHOOT_STATUSES = [
  'PENDING_DEPOSIT',
  'DEPOSIT_PAID',
  'CONFIRMED',
  'ASSIGNED',
  'IN_PROGRESS',
  'SHOT',
  'PHOTO_SELECTION',
  'EDITING',
  'DELIVERED',
  'COMPLETED',
  'EXPIRED',
  'RESCHEDULE_REQUESTED',
  'CANCELLED',
] as const;

export class ScheduleQueryDto {
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
}

export class ShootQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  /** Comma separated statuses, e.g. `SHOT,EDITING`. */
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : value,
  )
  @IsArray()
  @ArrayMaxSize(13)
  @IsIn(SHOOT_STATUSES, { each: true })
  statuses?: string[];
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @IsIn(['dueSoon', 'overdue']) deadline?: 'dueSoon' | 'overdue';
  @IsOptional() @IsIn(SHOOT_STATUSES) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) perPage = 10;
  @IsOptional()
  @IsIn(['startAt', 'createdAt', 'customerName', 'location', 'deliveryDueAt'])
  sort:
    'startAt' | 'createdAt' | 'customerName' | 'location' | 'deliveryDueAt' =
    'startAt';
  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'asc';
}
