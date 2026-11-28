import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class RevenueQueryDto {
  @IsOptional() @IsIn(['7d', '30d', '90d']) period: '7d' | '30d' | '90d' = '30d';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) perPage = 10;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['DEPOSIT', 'FINAL', 'REFUND']) status?: 'DEPOSIT' | 'FINAL' | 'REFUND';
  @IsOptional() @IsIn(['occurredAt', 'amountVnd']) sort: 'occurredAt' | 'amountVnd' = 'occurredAt';
  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'desc';
}

export class InvoiceQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) perPage = 10;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['ISSUED', 'VOID']) status?: 'ISSUED' | 'VOID';
  @IsOptional() @IsIn(['issuedAt', 'totalVnd', 'sequence']) sort: 'issuedAt' | 'totalVnd' | 'sequence' = 'issuedAt';
  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'desc';
}

export class EligibleInvoiceQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}

export class VoidInvoiceDto {
  @IsString() @MinLength(5) @MaxLength(500) reason!: string;
}
