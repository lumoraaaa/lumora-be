import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { RefundAccountDto } from '../bookings/bookings.dto.js';

export class SandboxWebhookDto {
  @IsString() @MinLength(4) @MaxLength(120) eventId!: string;
  @IsUUID() paymentId!: string;
  @IsInt() @Min(1) amountVnd!: number;
  @IsIn(['SUCCEEDED', 'FAILED']) result!: 'SUCCEEDED' | 'FAILED';
}

export class SandboxCheckoutDto {
  @IsString() @MinLength(64) @MaxLength(64) token!: string;
}

export class RecordFinalPaymentDto {
  @IsInt() @Min(1) amountVnd!: number;
  @IsIn(['CASH', 'BANK_TRANSFER']) method!: 'CASH' | 'BANK_TRANSFER';
  @IsString() @MinLength(2) @MaxLength(200) evidenceReference!: string;
}

export class RecordRefundDto extends RecordFinalPaymentDto {
  @IsString() @MinLength(2) @MaxLength(500) reason!: string;
}

export class AdminPaymentQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) perPage = 10;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional()
  @IsIn([
    'PENDING',
    'SUCCEEDED',
    'FAILED',
    'EXPIRED',
    'NEEDS_REVIEW',
    'LATE_PAID',
    'REFUND_PENDING',
    'REFUNDED',
  ])
  status?: string;
  @IsOptional()
  @IsIn(['createdAt', 'amountVnd', 'status'])
  sort: 'createdAt' | 'amountVnd' | 'status' = 'createdAt';
  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'desc';
}

export class CompleteRefundDto {
  @IsIn(['BANK_TRANSFER', 'CASH']) method!: 'BANK_TRANSFER' | 'CASH';
  @IsString() @MinLength(2) @MaxLength(200) evidenceReference!: string;
}

export class CreateRefundRequestDto {
  @IsInt() @Min(1) amountVnd!: number;
  @IsString() @MinLength(2) @MaxLength(500) reason!: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => RefundAccountDto)
  refundAccount?: RefundAccountDto;
}

export class AdminRefundQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) perPage = 20;
  @IsOptional() @IsIn(['PENDING', 'COMPLETED']) status?:
    | 'PENDING'
    | 'COMPLETED';
}

export class AdminBankTransactionQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) perPage = 20;
  @IsOptional()
  @IsIn([
    'MATCHED_PAYMENT',
    'MATCHED_REFUND',
    'NEEDS_REVIEW',
    'UNMATCHED',
    'IGNORED',
  ])
  outcome?:
    | 'MATCHED_PAYMENT'
    | 'MATCHED_REFUND'
    | 'NEEDS_REVIEW'
    | 'UNMATCHED'
    | 'IGNORED';
}
