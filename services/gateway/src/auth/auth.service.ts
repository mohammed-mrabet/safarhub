import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { IsNull, Repository } from 'typeorm';
import { GATEWAY_CONFIG, GatewayConfig } from '../config';
import { logins, refreshReuse } from '../metrics/metrics';
import { KeysService } from '../security/keys.service';
import { RefreshToken } from '../users/refresh-token.entity';
import { User } from '../users/user.entity';
import { PublicUser, toPublicUser, UsersService } from '../users/users.service';

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: PublicUser;
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UsersService,
    private readonly keys: KeysService,
    @InjectRepository(RefreshToken) private readonly tokens: Repository<RefreshToken>,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  async login(email: string, password: string, userAgent?: string): Promise<TokenPair> {
    const result = await this.users.verifyCredentials(email, password);
    logins.inc({ outcome: result.ok ? 'success' : result.reason });
    if (!result.ok) {
      // Same message for unknown e-mail, wrong password and locked account.
      throw new UnauthorizedException('Invalid credentials');
    }
    return this.issue(result.user, crypto.randomUUID(), userAgent);
  }

  async refresh(presented: string | undefined, userAgent?: string, now = new Date()): Promise<TokenPair> {
    if (!presented) throw new UnauthorizedException('Missing refresh token');
    const stored = await this.tokens.findOne({
      where: { tokenHash: sha256(presented) },
      relations: { user: true },
    });
    if (!stored || stored.revokedAt || stored.expiresAt <= now || !stored.user.active) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (stored.usedAt) {
      // A rotated token came back: someone holds a copy. Kill the whole session family.
      await this.revokeFamily(stored.family, now);
      refreshReuse.inc();
      this.logger.warn(`Refresh token reuse detected, family ${stored.family} revoked (user ${stored.user.id})`);
      throw new UnauthorizedException('Invalid refresh token');
    }
    // Conditional update: if two requests race with the same token, only one wins.
    const claimed = await this.tokens.update({ id: stored.id, usedAt: IsNull() }, { usedAt: now });
    if (!claimed.affected) {
      await this.revokeFamily(stored.family, now);
      throw new UnauthorizedException('Invalid refresh token');
    }
    return this.issue(stored.user, stored.family, userAgent);
  }

  async logout(presented: string | undefined, now = new Date()): Promise<void> {
    if (!presented) return;
    const stored = await this.tokens.findOne({ where: { tokenHash: sha256(presented) } });
    if (stored) await this.revokeFamily(stored.family, now);
  }

  private async revokeFamily(family: string, now: Date): Promise<void> {
    await this.tokens.update({ family, revokedAt: IsNull() }, { revokedAt: now });
  }

  private async issue(user: User, family: string, userAgent?: string): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString('base64url');
    const refreshTokenExpiresAt = new Date(Date.now() + this.config.jwt.refreshTtlSeconds * 1000);
    await this.tokens.save(
      this.tokens.create({
        id: crypto.randomUUID(),
        tokenHash: sha256(refreshToken),
        family,
        user,
        expiresAt: refreshTokenExpiresAt,
        usedAt: null,
        revokedAt: null,
        userAgent: userAgent?.slice(0, 255) ?? null,
      }),
    );
    const accessToken = await this.keys.signAccessToken({ sub: user.id, email: user.email, roles: user.roles, name: user.fullName, org: user.orgId });
    return {
      accessToken,
      accessTokenExpiresIn: this.config.jwt.accessTtlSeconds,
      refreshToken,
      refreshTokenExpiresAt,
      user: toPublicUser(user),
    };
  }
}
