import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Channel, ConsumeMessage } from 'amqplib';
import { PAYMENTS_CONFIG, PaymentsConfig } from '../config';
import { PaymentsService } from '../payments/payments.service';
import { AmqpConnection, EXCHANGE } from './amqp';

export const QUEUE = 'payments.booking-events';
export const DEAD_LETTER_EXCHANGE = 'safarhub.events.dlx.payments';
export const RETRY_HEADER = 'x-safarhub-retries';
export const MAX_RETRIES = 5;

export type Outcome = 'ack' | 'retry' | 'dead-letter';

interface Envelope {
  eventId: string;
  type: string;
  payload: Record<string, unknown>;
}

function parse(body: Buffer): Envelope | null {
  try {
    const e = JSON.parse(body.toString('utf8'));
    return typeof e?.eventId === 'string' && typeof e?.type === 'string' && e.payload && typeof e.payload === 'object' ? e : null;
  } catch {
    return null;
  }
}

/**
 * Saga compensation: booking events that call for a refund.
 *  - booking.cancelled         → refund `refundAmount` of the payment (cancellation policy applied by the booking API);
 *  - booking.payment_rejected  → refund the whole payment (it arrived for a booking that had expired);
 *  - booking.expired           → cancel an unfinished Stripe PaymentIntent, so it can no longer be paid.
 * Kept separate from the AMQP plumbing so it can be tested without a broker.
 */
export async function handleBookingEvent(payments: PaymentsService, body: Buffer, retries: number): Promise<Outcome> {
  const event = parse(body);
  if (!event) return 'dead-letter';
  const p = event.payload;
  try {
    if (event.type === 'booking.cancelled') {
      if (typeof p.paymentId === 'string' && typeof p.refundAmount === 'number' && p.refundAmount > 0) {
        await payments.refund(event.eventId, p.paymentId, p.refundAmount, p.cancelledBy === 'partner' ? 'cancelled_by_partner' : 'cancelled_by_traveller');
      }
    } else if (event.type === 'booking.payment_rejected') {
      if (typeof p.paymentId !== 'string' || typeof p.amount !== 'number') return 'dead-letter';
      await payments.refund(event.eventId, p.paymentId, p.amount, typeof p.reason === 'string' ? p.reason : 'payment_rejected');
    } else if (event.type === 'booking.expired') {
      if (typeof p.bookingId !== 'string') return 'dead-letter';
      await payments.abandonPending(p.bookingId);
    }
    return 'ack';
  } catch {
    return retries < MAX_RETRIES ? 'retry' : 'dead-letter';
  }
}

@Injectable()
export class BookingEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingEventsConsumer.name);
  private channel?: Channel;
  private stopping = false;

  constructor(
    private readonly amqp: AmqpConnection,
    private readonly payments: PaymentsService,
    @Inject(PAYMENTS_CONFIG) private readonly config: PaymentsConfig,
  ) {}

  onModuleInit(): void {
    if (!this.config.amqpUrl) return;
    void this.start();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    await this.channel?.close().catch(() => undefined);
  }

  private async start(attempt = 0): Promise<void> {
    try {
      const model = await this.amqp.connection();
      const ch = await model.createChannel();
      ch.on('error', (err) => this.logger.error(`Consumer channel error: ${err.message}`));
      ch.on('close', () => {
        if (!this.stopping) setTimeout(() => void this.start(), 2_000);
      });
      await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
      await ch.assertExchange(DEAD_LETTER_EXCHANGE, 'fanout', { durable: true });
      await ch.assertQueue(`${QUEUE}.dlq`, { durable: true });
      await ch.bindQueue(`${QUEUE}.dlq`, DEAD_LETTER_EXCHANGE, '');
      await ch.assertQueue(QUEUE, { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE });
      for (const key of ['booking.cancelled', 'booking.payment_rejected', 'booking.expired']) await ch.bindQueue(QUEUE, EXCHANGE, key);
      await ch.prefetch(10);
      await ch.consume(QUEUE, (msg) => msg && void this.onMessage(ch, msg));
      this.channel = ch;
      this.logger.log(`Consuming ${QUEUE}`);
    } catch (err) {
      const delay = Math.min(30_000, 1_000 * 2 ** attempt);
      this.logger.warn(`RabbitMQ unavailable (${(err as Error).message}), retrying in ${delay} ms`);
      if (!this.stopping) setTimeout(() => void this.start(attempt + 1), delay);
    }
  }

  private async onMessage(ch: Channel, msg: ConsumeMessage): Promise<void> {
    const retries = Number(msg.properties.headers?.[RETRY_HEADER] ?? 0);
    const outcome = await handleBookingEvent(this.payments, msg.content, retries);
    if (outcome === 'ack') {
      ch.ack(msg);
    } else if (outcome === 'retry') {
      await new Promise((r) => setTimeout(r, Math.min(5_000, 200 * 2 ** retries)));
      ch.sendToQueue(QUEUE, msg.content, { ...msg.properties, headers: { ...msg.properties.headers, [RETRY_HEADER]: retries + 1 } });
      ch.ack(msg);
    } else {
      ch.nack(msg, false, false);
    }
  }
}
