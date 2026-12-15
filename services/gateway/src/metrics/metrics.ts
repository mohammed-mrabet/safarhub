import { Injectable, Logger, NestMiddleware, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { createServer, Server } from 'node:http';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';

/**
 * Prometheus metrics, served on a separate port (METRICS_PORT, default 9464)
 * that is never published nor proxied: the public entry point only routes to
 * the application port.
 */
export const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const httpRequests = new Counter({
  name: 'http_requests_total',
  help: 'HTTP requests handled by the gateway',
  labelNames: ['method', 'route', 'status'] as const,
  registers: [registry],
});
export const httpDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration (gateway + upstream)',
  labelNames: ['route'] as const,
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});
export const logins = new Counter({
  name: 'auth_logins_total',
  help: 'Login attempts by outcome',
  labelNames: ['outcome'] as const,
  registers: [registry],
});
export const refreshReuse = new Counter({
  name: 'auth_refresh_token_reuse_total',
  help: 'Rotated refresh tokens presented again (likely theft): sessions revoked',
  registers: [registry],
});

/** Low-cardinality route label: never the raw URL (ids would explode the series). */
export function routeLabel(path: string): string {
  if (path.startsWith('/api/public/')) return 'api_public';
  if (path.startsWith('/api/')) return 'api';
  const known = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/me', '/auth/users', '/auth/token', '/health', '/.well-known/jwks.json'];
  return known.includes(path) ? path : 'other';
}

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const route = routeLabel(req.originalUrl.split('?')[0]);
    const end = httpDuration.startTimer({ route });
    res.on('finish', () => {
      end();
      httpRequests.inc({ method: req.method, route, status: String(res.statusCode) });
    });
    next();
  }
}

@Injectable()
export class MetricsServer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsServer.name);
  private server?: Server;

  onModuleInit(): void {
    const port = Number(process.env.METRICS_PORT ?? 9464);
    if (process.env.NODE_ENV === 'test' || port === 0) return;
    this.server = createServer(async (req, res) => {
      if (req.url !== '/metrics') {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader('Content-Type', registry.contentType);
      res.end(await registry.metrics());
    }).listen(port, '0.0.0.0', () => this.logger.log(`Metrics on :${port}/metrics`));
  }

  onModuleDestroy(): void {
    this.server?.close();
  }
}
