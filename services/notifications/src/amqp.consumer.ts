import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Channel, ChannelModel, ConsumeMessage } from 'amqplib';
import { connect } from 'amqplib';
import { InvalidEventError, parseEvent } from './events';
import { eventsHandled } from './metrics';
import { EventProcessor } from './processor';
import { NOTIFICATIONS_CONFIG, NotificationsConfig } from './config';

export const EXCHANGE = 'safarhub.events';
export const QUEUE = 'notifications.booking-events';
export const DEAD_LETTER_EXCHANGE = 'safarhub.events.dlx.notifications';
export const DEAD_LETTER_QUEUE = 'notifications.booking-events.dlq';
export const ROUTING_KEYS = ['booking.confirmed', 'booking.cancelled', 'booking.expired', 'booking.status_changed', 'payment.refunded'];
/** Header set by the consumer to count deliveries of a failing message. */
export const RETRY_HEADER = 'x-safarhub-retries';

export type Outcome = 'ack' | 'retry' | 'dead-letter';

/**
 * Decides what to do with one message. Kept separate from the AMQP plumbing so
 * the policy can be tested without a broker:
 *  - processed (or duplicate)               → ack
 *  - malformed (bad JSON, unknown type...)  → dead-letter at once, retrying won't help
 *  - transient failure (SMTP down...)       → retry up to maxRetries, then dead-letter
 */
export async function decide(
  processor: EventProcessor,
  body: Buffer,
  retries: number,
  maxRetries: number,
): Promise<Outcome> {
  let event;
  try {
    event = parseEvent(body);
  } catch (err) {
    if (err instanceof InvalidEventError) return 'dead-letter';
    throw err;
  }
  try {
    await processor.handle(event);
    return 'ack';
  } catch {
    return retries < maxRetries ? 'retry' : 'dead-letter';
  }
}

@Injectable()
export class AmqpConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AmqpConsumer.name);
  private connection?: ChannelModel;
  private channel?: Channel;
  private stopping = false;

  constructor(
    private readonly processor: EventProcessor,
    @Inject(NOTIFICATIONS_CONFIG) private readonly config: NotificationsConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.config.amqpUrl) {
      this.logger.warn('AMQP_URL not set: event consumption disabled');
      return;
    }
    void this.connectWithRetry();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    await this.channel?.close().catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
  }

  private async connectWithRetry(attempt = 1): Promise<void> {
    try {
      await this.start();
      this.logger.log(`Consuming ${QUEUE}`);
    } catch (err) {
      if (this.stopping) return;
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
      this.logger.warn(`RabbitMQ unavailable (${(err as Error).message}), retry in ${delay} ms`);
      setTimeout(() => void this.connectWithRetry(attempt + 1), delay);
    }
  }

  private async start(): Promise<void> {
    const connection = await connect(this.config.amqpUrl!);
    // Without these listeners an AMQP error is an unhandled 'error' event that kills the
    // process. Log it instead: the 'close' event that follows triggers a reconnection.
    connection.on('error', (err: Error) => this.logger.error(`RabbitMQ connection error: ${err.message}`));
    connection.on('close', () => {
      if (!this.stopping) void this.connectWithRetry();
    });
    const ch = await connection.createChannel();
    ch.on('error', (err: Error) => this.logger.error(`RabbitMQ channel error: ${err.message}`));
    // Topology is idempotent: declaring it on every start is safe.
    await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
    await ch.assertExchange(DEAD_LETTER_EXCHANGE, 'fanout', { durable: true });
    await ch.assertQueue(DEAD_LETTER_QUEUE, { durable: true });
    await ch.bindQueue(DEAD_LETTER_QUEUE, DEAD_LETTER_EXCHANGE, '');
    await ch.assertQueue(QUEUE, { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE });
    for (const key of ROUTING_KEYS) await ch.bindQueue(QUEUE, EXCHANGE, key);
    // Back-pressure: at most N unacknowledged messages at a time.
    await ch.prefetch(this.config.prefetch);
    await ch.consume(QUEUE, (msg) => void this.onMessage(ch, msg));
    this.connection = connection;
    this.channel = ch;
  }

  private async onMessage(ch: Channel, msg: ConsumeMessage | null): Promise<void> {
    if (!msg) return;
    const retries = Number(msg.properties.headers?.[RETRY_HEADER] ?? 0);
    const outcome = await decide(this.processor, msg.content, retries, this.config.maxRetries);
    eventsHandled.inc({ outcome });
    switch (outcome) {
      case 'ack':
        ch.ack(msg);
        break;
      case 'dead-letter':
        this.logger.error(`Message dead-lettered (${msg.fields.routingKey}, retries=${retries})`);
        ch.nack(msg, false, false);
        break;
      case 'retry':
        // Republish with an incremented counter after a short back-off, then ack the original.
        setTimeout(() => {
          ch.publish(EXCHANGE, msg.fields.routingKey, msg.content, {
            ...msg.properties,
            headers: { ...msg.properties.headers, [RETRY_HEADER]: retries + 1 },
          });
          ch.ack(msg);
        }, 500 * 2 ** retries);
        break;
    }
  }
}
