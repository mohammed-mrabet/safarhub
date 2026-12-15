import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createServer, Server } from 'node:http';
import { collectDefaultMetrics, Counter, Gauge, Registry } from 'prom-client';

/** Prometheus metrics on an internal port (METRICS_PORT, default 9464). */
export const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const eventsHandled = new Counter({
  name: 'notifications_events_total',
  help: 'Domain events consumed, by outcome',
  labelNames: ['outcome'] as const,
  registers: [registry],
});
export const emailsSent = new Counter({
  name: 'notifications_emails_total',
  help: 'E-mails sent to travellers, by template',
  labelNames: ['template'] as const,
  registers: [registry],
});
export const liveConnections = new Gauge({
  name: 'notifications_websocket_connections',
  help: 'Authenticated WebSocket connections currently open',
  registers: [registry],
});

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
