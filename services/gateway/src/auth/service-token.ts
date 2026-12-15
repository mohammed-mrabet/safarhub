import { Body, Controller, HttpCode, Inject, Post, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import { createHash, timingSafeEqual } from 'node:crypto';
import { GATEWAY_CONFIG, GatewayConfig } from '../config';
import { KeysService } from '../security/keys.service';
import { Public } from './guards';

export const SERVICE_TOKEN_TTL_SECONDS = 300;

export class ClientCredentialsDto {
  @IsString()
  @MaxLength(64)
  clientId: string;

  @IsString()
  @MaxLength(256)
  clientSecret: string;
}

/**
 * OAuth2 "client credentials" grant for internal services (e.g. the payments
 * service). Short-lived tokens (5 min), service-only roles, no refresh token.
 */
@Controller('auth')
export class ServiceTokenController {
  constructor(
    private readonly keys: KeysService,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('token')
  @HttpCode(200)
  async token(@Body() dto: ClientCredentialsDto) {
    const client = Object.prototype.hasOwnProperty.call(this.config.serviceClients, dto.clientId)
      ? this.config.serviceClients[dto.clientId]
      : undefined;
    // Compare fixed-length hashes in constant time, even for unknown clients.
    const presented = createHash('sha256').update(dto.clientSecret).digest();
    const expected = Buffer.from(client?.secretSha256 ?? '0'.repeat(64), 'hex');
    if (!client || !timingSafeEqual(presented, expected)) {
      throw new UnauthorizedException('Invalid client credentials');
    }
    const accessToken = await this.keys.signAccessToken(
      { sub: `svc:${dto.clientId}`, email: '', roles: client.roles },
      SERVICE_TOKEN_TTL_SECONDS,
    );
    return { accessToken, tokenType: 'Bearer', expiresIn: SERVICE_TOKEN_TTL_SECONDS };
  }
}
