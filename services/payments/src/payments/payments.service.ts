import {
  BadGatewayException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { DataSource, MoreThan, QueryFailedError, Repository } from 'typeorm';
import { TravellerClaims } from '../common/auth';
import { OutboxEvent } from '../messaging/outbox-event.entity';
import { paymentsTotal, refundsTotal } from '../metrics';
import { BookingClient, BookingNotFound, BookingToPay } from './booking-client';
import { IntentDto, PayDto } from './dto';
import { Payment } from './payment.entity';
import { IntentProvider, IntentState, isIntentProvider, luhnValid, PAYMENT_PROVIDER, PaymentProvider } from './provider';
import { WebhookEvent } from './webhook-event.entity';
import { Refund } from './refund.entity';

/** After this many declined attempts on one booking within an hour, stop: card testing. */
export const MAX_FAILED_ATTEMPTS = 5;

export interface PaymentView {
  id: string;
  bookingId: string;
  bookingReference: string;
  status: Payment['status'];
  amount: number;
  refundedAmount: number;
  currency: string;
  card: { brand: string | null; last4: string | null };
  failureCode: string | null;
  createdAt: string;
}

export function present(p: Payment): PaymentView {
  return {
    id: p.id,
    bookingId: p.bookingId,
    bookingReference: p.bookingReference,
    status: p.status,
    amount: p.amount,
    refundedAmount: p.refundedAmount,
    currency: p.currency,
    card: { brand: p.cardBrand, last4: p.cardLast4 },
    failureCode: p.failureCode,
    createdAt: p.createdAt.toISOString(),
  };
}

const isUniqueViolation = (err: unknown) =>
  err instanceof QueryFailedError && /unique|23505/i.test(`${(err.driverError as { code?: string })?.code ?? ''} ${err.message}`);

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    @InjectRepository(Refund) private readonly refunds: Repository<Refund>,
    private readonly db: DataSource,
    private readonly bookings: BookingClient,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  /**
   * Pays a held booking. Safe to retry with the same Idempotency-Key: the first
   * attempt's result is returned and the card is never charged twice.
   */
  async pay(user: TravellerClaims, dto: PayDto, idempotencyKey: string): Promise<Payment> {
    const previous = await this.payments.findOne({ where: { customerId: user.sub, idempotencyKey } });
    if (previous) return this.replay(previous, dto);

    if (isIntentProvider(this.provider)) {
      throw new ConflictException('Cards are collected by Stripe on this platform: create a payment intent instead');
    }
    const booking = await this.payableBooking(user, dto.bookingId);

    const { card } = dto;
    const errors: Record<string, string[]> = {};
    if (!luhnValid(card.number)) errors.number = ['Invalid card number'];
    const now = new Date();
    if (card.expYear < now.getUTCFullYear() || (card.expYear === now.getUTCFullYear() && card.expMonth < now.getUTCMonth() + 1)) {
      errors.expYear = ['This card has expired'];
    }
    if (Object.keys(errors).length) throw new UnprocessableEntityException({ message: 'Invalid card', errors });

    const recentFailures = await this.payments.count({
      where: { bookingId: booking.id, status: 'failed', createdAt: MoreThan(new Date(Date.now() - 3_600_000)) },
    });
    if (recentFailures >= MAX_FAILED_ATTEMPTS) {
      throw new HttpException('Too many declined attempts for this booking. Try again later or use another card.', 429);
    }

    // Reserve the booking first (unique index): two concurrent attempts cannot both charge.
    let payment = this.newPayment(user, booking, idempotencyKey, card.number.slice(-4));
    try {
      payment = await this.payments.save(payment);
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const raced = await this.payments.findOne({ where: { customerId: user.sub, idempotencyKey } });
      if (raced) return this.replay(raced, dto);
      throw new ConflictException('A payment for this booking is already in progress or done');
    }

    let result;
    try {
      result = await this.provider.charge(card, payment.amount, payment.currency, payment.id);
    } catch (err) {
      this.logger.error(`Provider error for ${payment.id}: ${(err as Error).message}`);
      await this.payments.update(payment.id, { status: 'failed', failureCode: 'provider_error', completedAt: new Date() });
      paymentsTotal.inc({ outcome: 'provider_error' });
      throw new BadGatewayException('The payment provider is unavailable, you were not charged');
    }

    await this.db.transaction(async (tx) => {
      Object.assign(payment, {
        status: result.ok ? 'succeeded' : 'failed',
        providerReference: result.ok ? result.reference : null,
        cardBrand: result.brand,
        cardLast4: result.last4,
        failureCode: result.ok ? null : result.code,
        completedAt: new Date(),
      });
      await tx.save(payment);
      if (result.ok) {
        // The booking API confirms the booking when it receives this event (saga).
        await tx.save(this.event('payment.succeeded', {
          paymentId: payment.id,
          bookingId: payment.bookingId,
          bookingReference: payment.bookingReference,
          amount: payment.amount,
          currency: payment.currency,
        }));
      }
    });
    paymentsTotal.inc({ outcome: result.ok ? 'succeeded' : result.code });
    return payment;
  }

  /**
   * Stripe flow, step 1: a PaymentIntent for the amount the booking API gives
   * (never the browser). The browser confirms it with Stripe; the outcome comes
   * back through the signed webhook. Calling again for the same booking resumes
   * the same intent, so a reload never creates a second charge.
   */
  async createIntent(user: TravellerClaims, dto: IntentDto, idempotencyKey: string): Promise<{ payment: Payment; clientSecret: string | null; publishableKey: string }> {
    const provider = this.intentProvider();
    const resume = async (p: Payment) => {
      if (p.bookingId !== dto.bookingId) throw new UnprocessableEntityException('This Idempotency-Key was already used for another booking');
      if (p.status !== 'pending' || !p.providerReference) return { payment: p, clientSecret: null, publishableKey: provider.publishableKey };
      const intent = await this.callProvider(() => provider.retrieveIntent(p.providerReference!));
      return { payment: p, clientSecret: intent.clientSecret, publishableKey: provider.publishableKey };
    };

    const previous = await this.payments.findOne({ where: { customerId: user.sub, idempotencyKey } });
    if (previous) return resume(previous);
    const booking = await this.payableBooking(user, dto.bookingId);
    const pending = await this.payments.findOne({ where: { bookingId: booking.id, customerId: user.sub, status: 'pending' } });
    if (pending) return resume(pending);

    let payment = this.newPayment(user, booking, idempotencyKey, null);
    try {
      payment = await this.payments.save(payment);
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const raced = await this.payments.findOne({ where: { bookingId: booking.id, customerId: user.sub, status: 'pending' } });
      if (raced) return resume(raced);
      throw new ConflictException('A payment for this booking is already in progress or done');
    }

    let intent: IntentState;
    try {
      intent = await provider.createIntent(payment.amount, payment.currency, {
        paymentId: payment.id, bookingId: payment.bookingId, bookingReference: payment.bookingReference,
      }, payment.id);
    } catch (err) {
      this.logger.error(`Stripe error creating the intent of ${payment.id}: ${(err as Error).message}`);
      await this.payments.update(payment.id, { status: 'failed', failureCode: 'provider_error', completedAt: new Date() });
      paymentsTotal.inc({ outcome: 'provider_error' });
      throw new BadGatewayException('The payment provider is unavailable, you were not charged');
    }
    payment.providerReference = intent.reference;
    await this.payments.update(payment.id, { providerReference: intent.reference });
    return { payment, clientSecret: intent.clientSecret, publishableKey: provider.publishableKey };
  }

  /**
   * Stripe flow, step 2: a verified webhook event. Idempotent per event id;
   * the intent is read back from Stripe, the event is only a notification.
   */
  async handleProviderEvent(event: { id: string; type: string; data: { object: { id?: string; object?: string } } }): Promise<'processed' | 'duplicate' | 'ignored'> {
    const handled = ['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled'];
    if (!handled.includes(event.type) || event.data.object.object !== 'payment_intent' || !event.data.object.id) return 'ignored';
    if (await this.db.getRepository(WebhookEvent).findOne({ where: { id: event.id } })) return 'duplicate';

    const payment = await this.payments.findOne({ where: { providerReference: event.data.object.id } });
    if (!payment) {
      this.logger.warn(`Webhook ${event.id}: no payment for intent ${event.data.object.id}`);
      return 'ignored';
    }
    const intent = await this.intentProvider().retrieveIntent(payment.providerReference!);

    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(WebhookEvent, { id: event.id, type: event.type });
        if (payment.status !== 'pending') return;
        if (intent.status === 'succeeded') {
          if (intent.amount !== payment.amount || intent.currency !== payment.currency) {
            // Cannot happen through our API; refuse rather than confirm a booking for the wrong amount.
            this.logger.error(`Intent ${intent.reference} amount/currency mismatch for ${payment.id}`);
            Object.assign(payment, { status: 'failed', failureCode: 'amount_mismatch', completedAt: new Date() });
            await tx.save(payment);
            return;
          }
          Object.assign(payment, {
            status: 'succeeded', cardBrand: intent.brand, cardLast4: intent.last4, failureCode: null, completedAt: new Date(),
          });
          await tx.save(payment);
          await tx.save(this.event('payment.succeeded', {
            paymentId: payment.id, bookingId: payment.bookingId, bookingReference: payment.bookingReference, amount: payment.amount, currency: payment.currency,
          }));
          paymentsTotal.inc({ outcome: 'succeeded' });
        } else if (intent.status === 'canceled') {
          Object.assign(payment, { status: 'failed', failureCode: payment.failureCode ?? 'canceled', completedAt: new Date() });
          await tx.save(payment);
        } else if (event.type === 'payment_intent.payment_failed') {
          // The traveller can try another card on the same intent: it stays pending.
          payment.failureCode = intent.failureCode ?? 'card_declined';
          await tx.save(payment);
          paymentsTotal.inc({ outcome: payment.failureCode });
        }
      });
    } catch (err) {
      if (isUniqueViolation(err)) return 'duplicate';
      throw err;
    }
    if (payment.status === 'failed' && payment.failureCode === 'amount_mismatch') {
      await this.intentProvider().refund(intent.reference, intent.amount, `mismatch-${payment.id}`);
    }
    return 'processed';
  }

  /** The hold expired: cancel an unfinished intent so it can no longer be paid. */
  async abandonPending(bookingId: string): Promise<void> {
    if (!isIntentProvider(this.provider)) return;
    const pending = await this.payments.find({ where: { bookingId, status: 'pending' } });
    for (const payment of pending) {
      if (!payment.providerReference) continue;
      try {
        await this.provider.cancelIntent(payment.providerReference);
      } catch (err) {
        const intent = await this.provider.retrieveIntent(payment.providerReference);
        // Paid at the last second: the webhook confirms it, the booking API rejects it, the saga refunds it.
        if (intent.status === 'succeeded') continue;
        if (intent.status !== 'canceled') throw err;
      }
      await this.payments.update({ id: payment.id, status: 'pending' }, { status: 'failed', failureCode: 'hold_expired', completedAt: new Date() });
    }
  }

  providerInfo(): { provider: string; publishableKey: string | null } {
    return { provider: this.provider.name, publishableKey: isIntentProvider(this.provider) ? this.provider.publishableKey : null };
  }

  listForBooking(user: TravellerClaims, bookingId: string): Promise<Payment[]> {
    return this.payments.find({ where: { customerId: user.sub, bookingId }, order: { createdAt: 'DESC' } });
  }

  /**
   * Compensation step of the saga: refunds (part of) a payment because the
   * booking was cancelled, or because the payment arrived for a booking that
   * could no longer be confirmed. Idempotent per event.
   */
  async refund(eventId: string, paymentId: string, requested: number, reason: string): Promise<Refund | null> {
    if (requested <= 0 || (await this.refunds.findOne({ where: { eventId } }))) return null;
    const payment = await this.payments.findOne({ where: { id: paymentId } });
    if (!payment || !['succeeded', 'partially_refunded'].includes(payment.status) || !payment.providerReference) {
      this.logger.warn(`Nothing to refund for ${paymentId} (event ${eventId})`);
      return null;
    }
    const amount = Math.min(requested, payment.amount - payment.refundedAmount);
    if (amount <= 0) return null;

    // The provider deduplicates on the idempotency key: a retried event cannot refund twice there either.
    const { reference } = await this.provider.refund(payment.providerReference, amount, eventId);
    try {
      return await this.db.transaction(async (tx) => {
        const refund = await tx.save(this.refunds.create({
          id: `re_${randomBytes(12).toString('hex')}`, eventId, paymentId, amount, reason: reason.slice(0, 40), providerReference: reference,
        }));
        payment.refundedAmount += amount;
        payment.status = payment.refundedAmount >= payment.amount ? 'refunded' : 'partially_refunded';
        await tx.save(payment);
        await tx.save(this.event('payment.refunded', {
          paymentId: payment.id,
          bookingId: payment.bookingId,
          bookingReference: payment.bookingReference,
          amount,
          currency: payment.currency,
          reason,
          customerEmail: payment.customerEmail,
          locale: payment.customerLocale,
        }));
        refundsTotal.inc({ reason: reason.slice(0, 40) });
        return refund;
      });
    } catch (err) {
      if (isUniqueViolation(err)) return null; // the same event processed concurrently
      throw err;
    }
  }

  private async payableBooking(user: TravellerClaims, bookingId: string): Promise<BookingToPay> {
    let booking: BookingToPay;
    try {
      booking = await this.bookings.get(bookingId);
    } catch (err) {
      if (err instanceof BookingNotFound) throw new NotFoundException('Booking not found');
      this.logger.error(`Booking API unavailable: ${(err as Error).message}`);
      throw new BadGatewayException('Booking service unavailable, please retry');
    }
    // Someone else's booking looks exactly like a missing one.
    if (booking.customerId !== user.sub) throw new NotFoundException('Booking not found');
    if (booking.status !== 'held') throw new ConflictException('This booking is not awaiting payment');
    return booking;
  }

  private newPayment(user: TravellerClaims, booking: BookingToPay, idempotencyKey: string, last4: string | null): Payment {
    return this.payments.create({
      id: `pay_${randomBytes(12).toString('hex')}`,
      bookingId: booking.id,
      bookingReference: booking.reference,
      customerId: user.sub,
      customerEmail: user.email,
      customerLocale: ['fr', 'en', 'ar'].includes(booking.locale) ? booking.locale : 'fr',
      idempotencyKey,
      amount: booking.total,
      currency: booking.currency,
      status: 'pending',
      provider: this.provider.name,
      providerReference: null,
      cardBrand: null,
      cardLast4: last4,
      failureCode: null,
      refundedAmount: 0,
      completedAt: null,
    });
  }

  private intentProvider(): IntentProvider {
    if (!isIntentProvider(this.provider)) throw new NotFoundException('Not available with this payment provider');
    return this.provider;
  }

  private async callProvider<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      this.logger.error(`Payment provider error: ${(err as Error).message}`);
      throw new BadGatewayException('The payment provider is unavailable, please retry');
    }
  }

  private replay(previous: Payment, dto: PayDto): Payment {
    if (previous.bookingId !== dto.bookingId) {
      throw new UnprocessableEntityException('This Idempotency-Key was already used for another booking');
    }
    return previous;
  }

  private event(type: string, payload: Record<string, unknown>): OutboxEvent {
    return Object.assign(new OutboxEvent(), { id: crypto.randomUUID(), type, payload, occurredAt: new Date(), publishedAt: null, attempts: 0 });
  }
}
