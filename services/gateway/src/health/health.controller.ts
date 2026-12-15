import { Controller, Get, Header } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { Public } from '../auth/guards';
import { KeysService } from '../security/keys.service';

@Controller()
@SkipThrottle()
export class HealthController {
  constructor(
    private readonly keys: KeysService,
    private readonly db: DataSource,
  ) {}

  /** Liveness and readiness (database reachable). */
  @Public()
  @Get('health')
  async health() {
    await this.db.query('SELECT 1');
    return { status: 'ok' };
  }

  /** Public keys used by the other services to verify access tokens. */
  @Public()
  @Get('.well-known/jwks.json')
  @Header('Cache-Control', 'public, max-age=300')
  jwks() {
    return this.keys.jwks();
  }
}
