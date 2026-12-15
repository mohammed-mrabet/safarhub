import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';

export class CardDto {
  /** Spaces and dashes are accepted, as people type them. */
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @IsString()
  @Matches(/^\d{12,19}$/, { message: 'Invalid card number' })
  number: string;

  @IsInt()
  @Min(1)
  @Max(12)
  expMonth: number;

  @IsInt()
  @Min(2000)
  @Max(2100)
  expYear: number;

  @IsString()
  @Matches(/^\d{3,4}$/, { message: 'Invalid security code' })
  cvc: string;
}

export class PayDto {
  @IsUUID()
  bookingId: string;

  @ValidateNested()
  @Type(() => CardDto)
  card: CardDto;
}

export class IntentDto {
  @IsUUID()
  bookingId: string;
}
