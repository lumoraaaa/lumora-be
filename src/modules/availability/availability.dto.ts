import { IsUUID, Matches } from 'class-validator';

export class AvailabilityQueryDto {
  @IsUUID()
  packageId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date phải có dạng YYYY-MM-DD.' })
  date!: string;
}
