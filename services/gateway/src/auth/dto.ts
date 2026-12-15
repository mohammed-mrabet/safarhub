import { ArrayNotEmpty, IsArray, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Role } from '../security/keys.service';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;
}

/**
 * Password policy follows NIST SP 800-63B: length matters more than character
 * classes, so we require 12+ characters and reject very common passwords.
 */
const COMMON_PASSWORDS = new Set([
  'password1234', '123456789012', 'azerty123456', 'qwerty123456', 'motdepasse12', 'administrator',
]);

export class CreateUserDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Matches(/^[^<>]*$/, { message: 'fullName must not contain angle brackets' })
  fullName: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsIn(['ADMIN', 'PARTNER', 'CUSTOMER'], { each: true })
  roles: Role[];

  /** Required for PARTNER accounts: the organisation whose properties they manage. */
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{1,64}$/)
  orgId?: string;
}

/** Self-service sign-up of a traveller (role CUSTOMER only, never chosen by the client). */
export class RegisterDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Matches(/^[^<>]*$/, { message: 'fullName must not contain angle brackets' })
  fullName: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password: string;
}

export function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase());
}

export class DeleteAccountDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;
}
