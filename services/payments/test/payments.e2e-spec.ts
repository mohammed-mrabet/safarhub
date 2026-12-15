import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { handleBookingEvent } from '../src/messaging/booking-events.consumer';
import { OutboxEvent } from '../src/messaging/outbox-event.entity';
import { EVENT_PUBLISHER, OutboxRelay } from '../src/messaging/outbox.relay';
import { Payment } from '../src/payments/payment.entity';
import { MAX_FAILED_ATTEMPTS, PaymentsService } from '../src/payments/payments.service';
import { PAYMENT_PROVIDER, PaymentProvider } from '../src/payments/provider';
import { BOOKING_ID, heldBooking, makeApp, makeTokens, startUpstream, VISA_OK } from './helpers';

describe('Payments (e2e)', () => {
  let app: INestApplication;
  let upstream: Awaited<ReturnType<typeof startUpstream>>;
  let alice: string;
  let bob: string;
  let partner: string;
  let key = 0;

  const http = () => request(app.getHttpServer());
  const pay = (body: object, token = alice, idempotencyKey: string | null = `key-${++key}-${Date.now()}`) => {
    const req = http().post('/api/payments').set('Authorization', `Bearer ${token}`).send(body);
    return idempotencyKey === null ? req : req.set('Idempotency-Key', idempotencyKey);
  };
  const outbox = () => app.get(DataSource).getRepository(OutboxEvent).find({ order: { occurredAt: 'ASC' } });

  beforeEach(async () => {
    upstream = await startUpstream();
    upstream.bookings.set(BOOKING_ID, heldBooking());
    const tokens = await makeTokens();
    [alice, bob, partner] = await Promise.all([tokens.sign('alice', ['CUSTOMER']), tokens.sign('bob', ['CUSTOMER']), tokens.sign('p', ['PARTNER'])]);
    app = await makeApp(upstream.url, tokens.verifier);
  });

  afterEach(async () => {
    await app.close();
    await new Promise((r) => upstream.server.close(r));
  });

  it('charges the amount given by the booking API and emits payment.succeeded', async () => {
    const res = await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201);
    expect(res.body).toMatchObject({ status: 'succeeded', amount: 170000, currency: 'MAD', card: { brand: 'visa', last4: '4242' }, bookingReference: 'SH-ABCDEFGH' });
    expect(res.body.id).toMatch(/^pay_[0-9a-f]{24}$/);
    const events = await outbox();
    expect(events.map((e) => e.type)).toEqual(['payment.succeeded']);
    expect(events[0].payload).toEqual({ paymentId: res.body.id, bookingId: BOOKING_ID, bookingReference: 'SH-ABCDEFGH', amount: 170000, currency: 'MAD' });
    // The amount cannot come from the browser.
    await pay({ bookingId: BOOKING_ID, card: VISA_OK, amount: 1 }).expect(400);
  });

  it('never stores or returns the card number', async () => {
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201);
    const rows = JSON.stringify(await app.get(DataSource).query('SELECT * FROM payments'));
    expect(rows).not.toContain('4242424242424242');
    expect(rows).toContain('"cardLast4":"4242"');
  });

  it('is idempotent: a retried request never charges twice', async () => {
    const provider = app.get<PaymentProvider>(PAYMENT_PROVIDER);
    const charge = jest.spyOn(provider, 'charge');
    const first = await pay({ bookingId: BOOKING_ID, card: VISA_OK }, alice, 'retry-me-123').expect(201);
    const again = await pay({ bookingId: BOOKING_ID, card: VISA_OK }, alice, 'retry-me-123').expect(201);
    expect(again.body.id).toBe(first.body.id);
    expect(charge).toHaveBeenCalledTimes(1);
    expect((await outbox()).length).toBe(1);

    await pay({ bookingId: '01a27000-0000-7000-8000-000000000002', card: VISA_OK }, alice, 'retry-me-123').expect(422);
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }, alice, null).expect(400);
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }, alice, 'bad key!').expect(400);
  });

  it('refuses a second payment for a booking already paid', async () => {
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201);
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(409);
  });

  it('returns 402 with a reason for declined cards, and lets the traveller try another card', async () => {
    const declined = await pay({ bookingId: BOOKING_ID, card: { ...VISA_OK, number: '4000000000000002' } }).expect(402);
    expect(declined.body).toMatchObject({ status: 'failed', failureCode: 'card_declined', card: { last4: '0002' } });
    const funds = await pay({ bookingId: BOOKING_ID, card: { ...VISA_OK, number: '4000 0000 0000 9995' } }).expect(402);
    expect(funds.body.failureCode).toBe('insufficient_funds');
    // A real-looking card is refused in test mode, never "charged".
    const real = await pay({ bookingId: BOOKING_ID, card: { ...VISA_OK, number: '4111111111111111' } }).expect(402);
    expect(real.body.failureCode).toBe('not_a_test_card');

    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201);
    expect((await outbox()).map((e) => e.type)).toEqual(['payment.succeeded']);
  });

  it('validates the card before calling the provider', async () => {
    const res = await pay({ bookingId: BOOKING_ID, card: { ...VISA_OK, number: '4242424242424241' } }).expect(422);
    expect(res.body.errors).toHaveProperty('number');
    await pay({ bookingId: BOOKING_ID, card: { ...VISA_OK, expYear: 2020 } }).expect(422);
    await pay({ bookingId: BOOKING_ID, card: { ...VISA_OK, cvc: '12' } }).expect(400);
    await pay({ bookingId: 'not-a-uuid', card: VISA_OK }).expect(400);
  });

  it('stops card testing after repeated declines', async () => {
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await pay({ bookingId: BOOKING_ID, card: { ...VISA_OK, number: '4000000000000002' } }).expect(402);
    }
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(429);
  });

  it('only lets a traveller pay their own held bookings', async () => {
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }, bob).expect(404);
    await pay({ bookingId: '01a27000-0000-7000-8000-00000000000f', card: VISA_OK }).expect(404);
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }, partner).expect(403);
    await http().post('/api/payments').send({ bookingId: BOOKING_ID, card: VISA_OK }).expect(401);

    upstream.bookings.set(BOOKING_ID, heldBooking({ status: 'expired' }));
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(409);
  });

  it('authenticates to the booking API with one cached service token', async () => {
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201);
    upstream.bookings.set(BOOKING_ID, heldBooking({ status: 'confirmed' }));
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(409);
    expect(upstream.tokens()).toBe(1);
    expect(upstream.seen.filter((s) => s.url.startsWith('/api/internal')).every((s) => s.authorization === 'Bearer svc-token-1')).toBe(true);
  });

  it('lists the payments of a booking, for its owner only', async () => {
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201);
    expect((await http().get(`/api/payments?bookingId=${BOOKING_ID}`).set('Authorization', `Bearer ${alice}`).expect(200)).body.items).toHaveLength(1);
    expect((await http().get(`/api/payments?bookingId=${BOOKING_ID}`).set('Authorization', `Bearer ${bob}`).expect(200)).body.items).toHaveLength(0);
  });

  describe('refunds (saga compensation)', () => {
    const event = (type: string, payload: object, eventId = `evt-${Math.random()}`) => Buffer.from(JSON.stringify({ eventId, type, version: 1, payload }));

    it('refunds what the cancellation policy allows, once per event', async () => {
      const paid = (await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201)).body;
      const service = app.get(PaymentsService);
      const cancelled = event('booking.cancelled', { bookingId: BOOKING_ID, paymentId: paid.id, refundAmount: 85000, cancelledBy: 'traveller' }, 'evt-cancel-1');

      expect(await handleBookingEvent(service, cancelled, 0)).toBe('ack');
      expect(await handleBookingEvent(service, cancelled, 0)).toBe('ack'); // redelivered
      const payment = await app.get(DataSource).getRepository(Payment).findOneByOrFail({ id: paid.id });
      expect(payment).toMatchObject({ status: 'partially_refunded', refundedAmount: 85000 });
      const refunded = (await outbox()).filter((e) => e.type === 'payment.refunded');
      expect(refunded).toHaveLength(1);
      expect(refunded[0].payload).toMatchObject({ amount: 85000, reason: 'cancelled_by_traveller', customerEmail: 'alice@example.com', locale: 'en' });
    });

    it('refunds a late payment in full and never more than was paid', async () => {
      const paid = (await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201)).body;
      const service = app.get(PaymentsService);
      await handleBookingEvent(service, event('booking.payment_rejected', { bookingId: BOOKING_ID, paymentId: paid.id, amount: 170000, reason: 'booking_expired' }), 0);
      await handleBookingEvent(service, event('booking.cancelled', { paymentId: paid.id, refundAmount: 170000 }), 0);
      const payment = await app.get(DataSource).getRepository(Payment).findOneByOrFail({ id: paid.id });
      expect(payment).toMatchObject({ status: 'refunded', refundedAmount: 170000 });
    });

    it('ignores cancellations with nothing to refund and parks malformed messages', async () => {
      const service = app.get(PaymentsService);
      expect(await handleBookingEvent(service, event('booking.cancelled', { paymentId: null, refundAmount: 0 }), 0)).toBe('ack');
      expect(await handleBookingEvent(service, event('booking.confirmed', {}), 0)).toBe('ack');
      expect(await handleBookingEvent(service, Buffer.from('{oops'), 0)).toBe('dead-letter');
      expect(await handleBookingEvent(service, event('booking.payment_rejected', { amount: 'x' }), 0)).toBe('dead-letter');
    });

    it('retries when refunding fails, then parks the message', async () => {
      const paid = (await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201)).body;
      jest.spyOn(app.get<PaymentProvider>(PAYMENT_PROVIDER), 'refund').mockRejectedValue(new Error('provider down'));
      const msg = event('booking.cancelled', { paymentId: paid.id, refundAmount: 1000 });
      expect(await handleBookingEvent(app.get(PaymentsService), msg, 0)).toBe('retry');
      expect(await handleBookingEvent(app.get(PaymentsService), msg, 5)).toBe('dead-letter');
    });
  });

  it('publishes outbox events in order and keeps them when the broker is down', async () => {
    await pay({ bookingId: BOOKING_ID, card: VISA_OK }).expect(201);
    const sent: { key: string; body: { eventId: string; type: string } }[] = [];
    let down = true;
    const relay = new OutboxRelay(app.get(DataSource).getRepository(OutboxEvent), {
      async publish(key, body) {
        if (down) throw new Error('broker down');
        sent.push({ key, body: JSON.parse(body.toString()) });
      },
    }, { amqpUrl: undefined } as never);
    expect(await relay.relayBatch()).toEqual({ published: 0, failed: 1 });
    down = false;
    expect(await relay.relayBatch()).toEqual({ published: 1, failed: 0 });
    expect(await relay.relayBatch()).toEqual({ published: 0, failed: 0 });
    expect(sent[0]).toMatchObject({ key: 'payment.succeeded', body: { type: 'payment.succeeded' } });
    expect(app.get(EVENT_PUBLISHER)).toBeDefined();
  });
});
