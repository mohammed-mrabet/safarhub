import { loadConfig, parseDuration } from '../src/config';

describe('configuration', () => {
  it('parses durations', () => {
    expect(parseDuration('15m')).toBe(900);
    expect(parseDuration('7d')).toBe(604800);
    expect(() => parseDuration('15 minutes')).toThrow();
  });

  it('refuses to start in production with insecure settings', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/JWT_PRIVATE_KEY is required/);
    expect(() =>
      loadConfig({ NODE_ENV: 'production', JWT_PRIVATE_KEY: 'k', DATABASE_URL: 'postgres://x', CORS_ORIGINS: '*' }),
    ).toThrow(/CORS_ORIGINS/);
    expect(() =>
      loadConfig({
        NODE_ENV: 'production', JWT_PRIVATE_KEY: 'k', DATABASE_URL: 'postgres://x',
        SEED_ADMIN_EMAIL: 'a@b.c', SEED_ADMIN_PASSWORD: 'short',
      }),
    ).toThrow(/SEED_ADMIN_PASSWORD/);
  });

  it('refuses long-lived access tokens', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', JWT_ACCESS_TTL: '2h' })).toThrow(/must not exceed 1h/);
  });

  it('accepts a complete production configuration', () => {
    const cfg = loadConfig({
      NODE_ENV: 'production', JWT_PRIVATE_KEY: 'line1\\nline2', DATABASE_URL: 'postgres://x',
      CORS_ORIGINS: 'https://app.example, https://jobs.example',
    });
    expect(cfg.jwt.privateKeyPem).toBe('line1\nline2');
    expect(cfg.corsOrigins).toEqual(['https://app.example', 'https://jobs.example']);
  });
});
