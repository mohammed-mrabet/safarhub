export interface NotificationsConfig {
  env: string;
  port: number;
  amqpUrl?: string;
  prefetch: number;
  maxRetries: number;
  smtpUrl: string;
  mailFrom: string;
  jwksUrl: string;
  jwtIssuer: string;
  jwtAudience: string;
}

export const NOTIFICATIONS_CONFIG = Symbol('NOTIFICATIONS_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): NotificationsConfig {
  const cfg: NotificationsConfig = {
    env: env.NODE_ENV ?? 'development',
    port: Number(env.PORT ?? 3002),
    amqpUrl: env.AMQP_URL,
    prefetch: Number(env.AMQP_PREFETCH ?? 10),
    maxRetries: Number(env.MAX_RETRIES ?? 5),
    smtpUrl: env.SMTP_URL ?? 'smtp://localhost:1025',
    mailFrom: env.MAIL_FROM ?? 'SafarHub <no-reply@safarhub.local>',
    jwksUrl: env.JWKS_URL ?? 'http://localhost:3000/.well-known/jwks.json',
    jwtIssuer: env.JWT_ISSUER ?? 'safarhub-gateway',
    jwtAudience: env.JWT_AUDIENCE ?? 'safarhub',
  };
  if (cfg.env === 'production' && !cfg.amqpUrl) throw new Error('AMQP_URL is required in production');
  return cfg;
}
