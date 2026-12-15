import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createServer, Server } from 'node:http';
import { collectDefaultMetrics, Counter, Registry } from 'prom-client';
import { PAYMENTS_CONFIG, PaymentsConfig } from './config';

export const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const paymentsTotal = new Counter({
  name: 'payments_total',
  help: 'Card payment attempts by outcome (succeeded, or the decline code)',
  labelNames: ['outcome'],
  registers: [registry],
});
export const refundsTotal = new Counter({
  name: 'payments_refunds_total',
  help: 'Refunds issued, by reason',
  labelNames: ['reason'],
  registers: [registry],
});

export const webhooksTotal = new Counter({
  name: 'payments_webhooks_total',
  help: 'Provider webhooks received, by outcome (processed, duplicate, ignored, bad_signature)',
  labelNames: ['outcome'],
  registers: [registry],
});

/** Metrics on a separate internal port, never exposed through the gateway. */
@Injectable()
export class MetricsServer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsServer.name);
  private server?: Server;

  constructor(@Inject(PAYMENTS_CONFIG) private readonly config: PaymentsConfig) {}

  onModuleInit(): void {
    if (this.config.env === 'test') return;
    this.server = createServer((req, res) => {
      if (req.url !== '/metrics') {
        res.writeHead(404).end();
        return;
      }
      registry.metrics().then((body) => res.writeHead(200, { 'Content-Type': registry.contentType }).end(body));
    }).listen(this.config.metricsPort, () => this.logger.log(`Metrics on :${this.config.metricsPort}/metrics`));
  }

  onModuleDestroy(): void {
    this.server?.close();
  }
}
