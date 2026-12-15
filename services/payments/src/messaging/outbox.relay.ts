import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { PAYMENTS_CONFIG, PaymentsConfig } from '../config';
import { AmqpConnection, EXCHANGE } from './amqp';
import { OutboxEvent } from './outbox-event.entity';

export interface EventPublisher {
  publish(routingKey: string, body: Buffer, messageId: string): Promise<void>;
}

export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER');

@Injectable()
export class AmqpEventPublisher implements EventPublisher {
  constructor(private readonly amqp: AmqpConnection) {}

  async publish(routingKey: string, body: Buffer, messageId: string): Promise<void> {
    const ch = await this.amqp.confirmChannel();
    await new Promise<void>((resolve, reject) => {
      ch.publish(EXCHANGE, routingKey, body, { persistent: true, contentType: 'application/json', messageId }, (err) => (err ? reject(err) : resolve()));
    });
  }
}

/** Publishes outbox events in order, at least once (consumers are idempotent). */
@Injectable()
export class OutboxRelay implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectRepository(OutboxEvent) private readonly outbox: Repository<OutboxEvent>,
    @Inject(EVENT_PUBLISHER) private readonly publisher: EventPublisher,
    @Inject(PAYMENTS_CONFIG) private readonly config: PaymentsConfig,
  ) {}

  onModuleInit(): void {
    if (!this.config.amqpUrl) return;
    this.timer = setInterval(() => void this.relayBatch().catch((err) => this.logger.error(`Relay failed: ${err.message}`)), this.config.outboxIntervalMs);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async relayBatch(limit = 50): Promise<{ published: number; failed: number }> {
    if (this.running) return { published: 0, failed: 0 };
    this.running = true;
    let published = 0;
    try {
      const pending = await this.outbox.find({ where: { publishedAt: IsNull() }, order: { occurredAt: 'ASC', id: 'ASC' }, take: limit });
      for (const event of pending) {
        const envelope = { eventId: event.id, type: event.type, version: 1, occurredAt: event.occurredAt.toISOString(), payload: event.payload };
        try {
          await this.publisher.publish(event.type, Buffer.from(JSON.stringify(envelope)), event.id);
        } catch (err) {
          // Stop at the first failure to keep the order; retried at the next tick.
          await this.outbox.update(event.id, { attempts: event.attempts + 1 });
          this.logger.warn(`Event ${event.id} not published yet: ${(err as Error).message}`);
          return { published, failed: 1 };
        }
        await this.outbox.update(event.id, { publishedAt: new Date() });
        published++;
      }
      return { published, failed: 0 };
    } finally {
      this.running = false;
    }
  }
}
