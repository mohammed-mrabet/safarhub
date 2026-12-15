/**
 * Typed configuration, read once from the environment and validated at startup.
 * In production the process refuses to start with missing or weak settings.
 */
export interface PaymentsConfig {
  env: 'development' | 'test' | 'production';
  port: number;
  db: { type: 'postgres' | 'better-sqlite3'; url: string };
  /** Gateway: public keys to verify travellers' tokens, and the token endpoint for our own service token. */
  gatewayUrl: string;
  jwt: { issuer: string; audience: string };
  bookingApiUrl: string;
  clientId: string;
  clientSecret: string;
  amqpUrl?: string;
  /** Poll interval of the outbox relay. */
  outboxIntervalMs: number;
  metricsPort: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): PaymentsConfig {
  const mode = (env.NODE_ENV ?? 'development') as PaymentsConfig['env'];
  if (!['development', 'test', 'production'].includes(mode)) {
    throw new Error(`NODE_ENV must be development, test or production (got "${mode}")`);
  }
  const cfg: PaymentsConfig = {
    env: mode,
    port: Number(env.PORT ?? 3004),
    db: env.DATABASE_URL ? { type: 'postgres', url: env.DATABASE_URL } : { type: 'better-sqlite3', url: env.SQLITE_PATH ?? ':memory:' },
    gatewayUrl: (env.GATEWAY_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
    jwt: { issuer: env.JWT_ISSUER ?? 'safarhub-gateway', audience: env.JWT_AUDIENCE ?? 'safarhub' },
    bookingApiUrl: (env.BOOKING_API_URL ?? 'http://localhost:8000').replace(/\/$/, ''),
    clientId: 'payments',
    clientSecret: env.PAYMENTS_CLIENT_SECRET ?? '',
    amqpUrl: env.AMQP_URL || undefined,
    outboxIntervalMs: Number(env.OUTBOX_INTERVAL_MS ?? 500),
    metricsPort: Number(env.METRICS_PORT ?? 9464),
  };
  if (cfg.env === 'production') {
    const problems: string[] = [];
    if (cfg.db.type !== 'postgres') problems.push('DATABASE_URL (PostgreSQL) is required');
    if (cfg.clientSecret.length < 32) problems.push('PAYMENTS_CLIENT_SECRET (32+ characters) is required');
    if (!cfg.amqpUrl) problems.push('AMQP_URL is required');
    if (problems.length) throw new Error(`Invalid production configuration: ${problems.join('; ')}`);
  }
  return cfg;
}

export const PAYMENTS_CONFIG = Symbol('PAYMENTS_CONFIG');
