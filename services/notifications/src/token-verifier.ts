import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';

export interface StaffClaims extends JWTPayload {
  sub: string;
  roles: string[];
  /** Partner organisation, for PARTNER accounts. */
  org?: string;
  exp: number;
}

export interface TokenVerifier {
  verify(token: string): Promise<StaffClaims>;
}

export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');

/**
 * Verifies access tokens with the gateway's public keys (JWKS). Keys are cached
 * and refetched on rotation. This service never holds a signing key.
 */
export class JwksTokenVerifier implements TokenVerifier {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    jwksUrl: string,
    private readonly issuer: string,
    private readonly audience: string,
  ) {
    this.jwks = createRemoteJWKSet(new URL(jwksUrl), { cooldownDuration: 30_000, cacheMaxAge: 600_000 });
  }

  async verify(token: string): Promise<StaffClaims> {
    const { payload } = await jwtVerify(token, this.jwks, {
      algorithms: ['RS256'],
      issuer: this.issuer,
      audience: this.audience,
    });
    if (typeof payload.sub !== 'string' || !Array.isArray(payload.roles) || typeof payload.exp !== 'number') {
      throw new Error('Malformed token claims');
    }
    return payload as StaffClaims;
  }
}
