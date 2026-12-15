import { createHash } from 'node:crypto';

/**
 * Typed configuration, read once from the environment and validated at startup.
 * In production the process refuses to start with missing or weak settings
 * rather than running with insecure defaults.
 */
export interface GatewayConfig {
  env: 'development' | 'test' | 'production';
  port: number;
  /** Origins allowed by CORS (partner extranet and travellers' site). */
  corsOrigins: string[];
  db: { type: 'postgres' | 'better-sqlite3'; url: string };
  jwt: {
    issuer: string;
    audience: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
    /** PKCS#8 PEM private key. Generated in memory when absent outside production. */
    privateKeyPem?: string;
    keyId: string;
  };
  /** Booking API (Symfony): catalogue, bookings, extranet. */
  bookingApiUrl: string;
  /** Payments service (NestJS): /api/payments/**. */
  paymentsApiUrl: string;
  /** Account lockout after N failed logins, for lockMinutes. */
  lockout: { maxFailures: number; lockMinutes: number };
  seedAdmin?: { email: string; password: string };
  /** Demo partner and traveller accounts (demo stacks only), all with this password. */
  seedDemoPassword?: string;
  /** Machine clients: clientId -> SHA-256 of the secret (the secret itself is never kept). */
  serviceClients: Record<string, { secretSha256: string; roles: ('SERVICE_PAYMENTS' | 'SERVICE_REVIEWS')[] }>;
  maxBodyBytes: number;
}

const DURATION = /^(\d+)([smhd])$/;

export function parseDuration(value: string): number {
  const m = DURATION.exec(value.trim());
  if (!m) throw new Error(`Invalid duration "${value}" (expected e.g. 15m, 7d)`);
  const n = Number(m[1]);
  const unit = { s: 1, m: 60, h: 3600, d: 86400 }[m[2] as 's' | 'm' | 'h' | 'd'];
  return n * unit;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const mode = (env.NODE_ENV ?? 'development') as GatewayConfig['env'];
  if (!['development', 'test', 'production'].includes(mode)) {
    throw new Error(`NODE_ENV must be development, test or production (got "${mode}")`);
  }

  const cfg: GatewayConfig = {
    env: mode,
    port: Number(env.PORT ?? 3000),
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:3001')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    db: env.DATABASE_URL
      ? { type: 'postgres', url: env.DATABASE_URL }
      : { type: 'better-sqlite3', url: env.SQLITE_PATH ?? ':memory:' },
    jwt: {
      issuer: env.JWT_ISSUER ?? 'safarhub-gateway',
      audience: env.JWT_AUDIENCE ?? 'safarhub',
      accessTtlSeconds: parseDuration(env.JWT_ACCESS_TTL ?? '15m'),
      refreshTtlSeconds: parseDuration(env.JWT_REFRESH_TTL ?? '7d'),
      privateKeyPem: env.JWT_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      keyId: env.JWT_KEY_ID ?? 'safarhub-1',
    },
    bookingApiUrl: (env.BOOKING_API_URL ?? 'http://localhost:8000').replace(/\/$/, ''),
    paymentsApiUrl: (env.PAYMENTS_API_URL ?? 'http://localhost:3004').replace(/\/$/, ''),
    lockout: {
      maxFailures: Number(env.LOCKOUT_MAX_FAILURES ?? 5),
      lockMinutes: Number(env.LOCKOUT_MINUTES ?? 15),
    },
    seedAdmin:
      env.SEED_ADMIN_EMAIL && env.SEED_ADMIN_PASSWORD
        ? { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }
        : undefined,
    seedDemoPassword: env.SEED_DEMO_PASSWORD || undefined,
    // JSON only, no file uploads: 64 KB is plenty.
    maxBodyBytes: Number(env.MAX_BODY_BYTES ?? 64 * 1024),
    serviceClients: {
      ...(env.PAYMENTS_CLIENT_SECRET ? { payments: { secretSha256: sha256(env.PAYMENTS_CLIENT_SECRET), roles: ['SERVICE_PAYMENTS'] as const } } : {}),
      ...(env.REVIEWS_CLIENT_SECRET ? { reviews: { secretSha256: sha256(env.REVIEWS_CLIENT_SECRET), roles: ['SERVICE_REVIEWS'] as const } } : {}),
    } as GatewayConfig['serviceClients'],
  };
  for (const name of ['PAYMENTS_CLIENT_SECRET', 'REVIEWS_CLIENT_SECRET']) {
    if (env[name] !== undefined && env[name]!.length < 32) throw new Error(`${name} must be at least 32 characters`);
  }
  if (cfg.seedDemoPassword !== undefined && cfg.seedDemoPassword.length < 12) {
    throw new Error('SEED_DEMO_PASSWORD must be at least 12 characters');
  }

  if (cfg.env === 'production') {
    const problems: string[] = [];
    if (!cfg.jwt.privateKeyPem) problems.push('JWT_PRIVATE_KEY is required');
    if (cfg.db.type !== 'postgres') problems.push('DATABASE_URL (PostgreSQL) is required');
    if (cfg.corsOrigins.some((o) => o === '*')) problems.push('CORS_ORIGINS must not contain "*"');
    if (cfg.seedAdmin && cfg.seedAdmin.password.length < 12) {
      problems.push('SEED_ADMIN_PASSWORD must be at least 12 characters');
    }
    if (problems.length) throw new Error(`Invalid production configuration: ${problems.join('; ')}`);
  }
  if (cfg.jwt.accessTtlSeconds > 3600) {
    throw new Error('JWT_ACCESS_TTL must not exceed 1h: access tokens cannot be revoked');
  }
  return cfg;
}

export const GATEWAY_CONFIG = Symbol('GATEWAY_CONFIG');
