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
  ValidateNested,
} from 'class-validator';

export const PAYMENT_OPTIONS = ['PAY_NOW', 'PAY_LATER'] as const;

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

  /** PAY_NOW: pay the whole price by QR now; PAY_LATER (default): pay after the shoot. */
  @IsOptional()
  @IsIn(PAYMENT_OPTIONS)
  paymentOption?: (typeof PAYMENT_OPTIONS)[number];
}

export const CUSTOMER_BOOKING_GROUPS = [
  'upcoming',
  'production',
  'done',
  'closed',
] as const;

export class CustomerBookingQueryDto {
  @IsOptional()
  @IsIn(CUSTOMER_BOOKING_GROUPS)
  group?: (typeof CUSTOMER_BOOKING_GROUPS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;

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

export class RefundAccountDto {
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  bankCode!: string;

  @IsString()
  @MinLength(4)
  @MaxLength(40)
  accountNumber!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  accountName!: string;
}

export class CancelBookingDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => RefundAccountDto)
  refundAccount?: RefundAccountDto;
}

export class AdminCancelBookingDto extends CancelBookingDto {
  @IsIn(['CUSTOMER', 'STUDIO'])
  initiator!: 'CUSTOMER' | 'STUDIO';
}

export class CancellationQuoteQueryDto {
  @IsOptional()
  @IsIn(['CUSTOMER', 'STUDIO'])
  initiator: 'CUSTOMER' | 'STUDIO' = 'STUDIO';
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
