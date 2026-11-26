import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateAccountDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^(|\+?[0-9 .-]{8,20})$/, {
    message: 'Số điện thoại không hợp lệ.',
  })
  phone?: string;

  @IsOptional() @IsBoolean() emailNotifications?: boolean;
}

export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string;
  @IsString() @MinLength(8) @MaxLength(128) newPassword!: string;
}
