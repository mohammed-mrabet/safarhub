import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  exportJWK,
  generateKeyPair,
  importPKCS8,
  JWK,
  JWTPayload,
  jwtVerify,
  KeyLike,
  SignJWT,
} from 'jose';
import { createPublicKey, KeyObject } from 'node:crypto';
import { GATEWAY_CONFIG, GatewayConfig } from '../config';

/** ADMIN: platform team. PARTNER: a hotel or tour operator (with an organisation). CUSTOMER: a traveller. */
export type Role = 'ADMIN' | 'PARTNER' | 'CUSTOMER';
/** Roles of machine clients (OAuth2 client credentials), never given to people. */
export type ServiceRole = 'SERVICE_PAYMENTS' | 'SERVICE_REVIEWS';

export interface AccessClaims extends JWTPayload {
  sub: string;
  email: string;
  name?: string;
  /** Partner organisation, for PARTNER accounts. */
  org?: string;
  roles: (Role | ServiceRole)[];
}

/**
 * Owns the RS256 signing key. Only the gateway can sign tokens; the other
 * services verify them with the public key published at /.well-known/jwks.json,
 * so a compromised downstream service cannot mint tokens.
 */
@Injectable()
export class KeysService implements OnModuleInit {
  private readonly logger = new Logger(KeysService.name);
  private privateKey!: KeyLike | KeyObject;
  private publicKey!: KeyLike | KeyObject;
  private publicJwk!: JWK;

  constructor(@Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig) {}

  async onModuleInit(): Promise<void> {
    if (this.config.jwt.privateKeyPem) {
      this.privateKey = await importPKCS8(this.config.jwt.privateKeyPem, 'RS256');
      this.publicKey = createPublicKey(this.config.jwt.privateKeyPem);
    } else {
      // Development and tests only: loadConfig() refuses this in production.
      this.logger.warn('No JWT_PRIVATE_KEY set: using an ephemeral key (tokens die with the process)');
      const pair = await generateKeyPair('RS256', { modulusLength: 2048, extractable: true });
      this.privateKey = pair.privateKey;
      this.publicKey = pair.publicKey;
    }
    const jwk = await exportJWK(this.publicKey);
    this.publicJwk = { ...jwk, kid: this.config.jwt.keyId, alg: 'RS256', use: 'sig' };
  }

  jwks(): { keys: JWK[] } {
    return { keys: [this.publicJwk] };
  }

  async signAccessToken(
    claims: { sub: string; email: string; roles: (Role | ServiceRole)[]; name?: string; org?: string | null },
    ttlSeconds = this.config.jwt.accessTtlSeconds,
  ): Promise<string> {
    const payload: Record<string, unknown> = { email: claims.email, roles: claims.roles };
    if (claims.name) payload.name = claims.name;
    if (claims.org) payload.org = claims.org;
    return new SignJWT(payload)
      .setProtectedHeader({ alg: 'RS256', kid: this.config.jwt.keyId, typ: 'JWT' })
      .setSubject(claims.sub)
      .setIssuer(this.config.jwt.issuer)
      .setAudience(this.config.jwt.audience)
      .setIssuedAt()
      .setExpirationTime(`${ttlSeconds}s`)
      .setJti(crypto.randomUUID())
      .sign(this.privateKey);
  }

  /** Verifies signature, algorithm, issuer, audience and expiry. Throws on any failure. */
  async verifyAccessToken(token: string): Promise<AccessClaims> {
    const { payload } = await jwtVerify(token, this.publicKey, {
      algorithms: ['RS256'],
      issuer: this.config.jwt.issuer,
      audience: this.config.jwt.audience,
      clockTolerance: 5,
    });
    if (typeof payload.sub !== 'string' || !Array.isArray(payload.roles)) {
      throw new Error('Malformed token claims');
    }
    return payload as AccessClaims;
  }
}
