import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';

export interface TravellerClaims extends JWTPayload {
  sub: string;
  email: string;
  roles: string[];
}

export interface TokenVerifier {
  verify(token: string): Promise<TravellerClaims>;
}

export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');

/** Verifies access tokens with the gateway's public keys (JWKS). This service never holds a signing key. */
export class JwksTokenVerifier implements TokenVerifier {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    jwksUrl: string,
    private readonly issuer: string,
    private readonly audience: string,
  ) {
    this.jwks = createRemoteJWKSet(new URL(jwksUrl), { cooldownDuration: 30_000, cacheMaxAge: 600_000 });
  }

  async verify(token: string): Promise<TravellerClaims> {
    const { payload } = await jwtVerify(token, this.jwks, { algorithms: ['RS256'], issuer: this.issuer, audience: this.audience });
    if (typeof payload.sub !== 'string' || !Array.isArray(payload.roles)) throw new Error('Malformed token claims');
    return payload as TravellerClaims;
  }
}

export interface AuthenticatedRequest extends Request {
  user?: TravellerClaims;
}

/**
 * Only travellers pay, for their own bookings. The gateway already checked the
 * token; it is verified again here (defence in depth).
 */
@Injectable()
export class TravellerGuard implements CanActivate {
  constructor(@Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw new UnauthorizedException('Missing bearer token');
    try {
      req.user = await this.verifier.verify(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    if (!req.user.roles.includes('CUSTOMER')) throw new ForbiddenException('Only travellers can pay');
    return true;
  }
}
