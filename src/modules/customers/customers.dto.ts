import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const CUSTOMER_SEGMENTS = [
  'new',
  'upcoming',
  'repeat',
  'inactive',
] as const;
export const CUSTOMER_SORTS = [
  'createdAt',
  'name',
  'lastBookingAt',
  'nextBookingAt',
  'bookings',
  'netPaidVnd',
] as const;

export class CustomerQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED']) status?: 'ACTIVE' | 'SUSPENDED';
  @IsOptional()
  @IsIn(CUSTOMER_SEGMENTS)
  segment?: (typeof CUSTOMER_SEGMENTS)[number];
  @IsOptional() @IsString() @MaxLength(40) tag?: string;
  @IsOptional()
  @IsIn(CUSTOMER_SORTS)
  sort: (typeof CUSTOMER_SORTS)[number] = 'createdAt';
  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'desc';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) perPage = 20;
}

export class UpdateCustomerDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^(|\+?[0-9 .-]{8,20})$/, {
    message: 'Số điện thoại không hợp lệ.',
  })
  phone?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class CustomerStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED']) status!: 'ACTIVE' | 'SUSPENDED';
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class CustomerNoteDto {
  @IsString() @MinLength(1) @MaxLength(3000) body!: string;
  @IsOptional() @IsBoolean() pinned?: boolean;
}

export class UpdateCustomerNoteDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(3000) body?: string;
  @IsOptional() @IsBoolean() pinned?: boolean;
}
