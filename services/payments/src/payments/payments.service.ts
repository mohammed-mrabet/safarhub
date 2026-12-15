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
import { BookingClient, BookingNotFound } from './booking-client';
import { PayDto } from './dto';
import { Payment } from './payment.entity';
import { luhnValid, PAYMENT_PROVIDER, PaymentProvider } from './provider';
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

    let booking;
    try {
      booking = await this.bookings.get(dto.bookingId);
    } catch (err) {
      if (err instanceof BookingNotFound) throw new NotFoundException('Booking not found');
      this.logger.error(`Booking API unavailable: ${(err as Error).message}`);
      throw new BadGatewayException('Booking service unavailable, please retry');
    }
    // Someone else's booking looks exactly like a missing one.
    if (booking.customerId !== user.sub) throw new NotFoundException('Booking not found');
    if (booking.status !== 'held') throw new ConflictException('This booking is not awaiting payment');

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
    let payment = this.payments.create({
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
      cardLast4: card.number.slice(-4),
      failureCode: null,
      refundedAmount: 0,
      completedAt: null,
    });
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
