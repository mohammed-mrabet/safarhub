import { INestApplication } from '@nestjs/common';
import Stripe from 'stripe';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { loadConfig } from '../src/config';
import { handleBookingEvent } from '../src/messaging/booking-events.consumer';
import { OutboxEvent } from '../src/messaging/outbox-event.entity';
import { Payment } from '../src/payments/payment.entity';
import { PaymentsService } from '../src/payments/payments.service';
import { startFakeStripe } from './fake-stripe';
import { BOOKING_ID, heldBooking, makeApp, makeTokens, SERVICE_SECRET, startUpstream, VISA_OK } from './helpers';

const WEBHOOK_SECRET = 'whsec_test_secret_for_signatures';
const signer = new Stripe('sk_test_fake');

describe('Stripe provider (test mode, e2e)', () => {
  let app: INestApplication;
  let upstream: Awaited<ReturnType<typeof startUpstream>>;
  let stripe: Awaited<ReturnType<typeof startFakeStripe>>;
  let alice: string;
  let bob: string;
  let key = 0;

  const http = () => request(app.getHttpServer());
  const createIntent = (token = alice, idempotencyKey = `intent-${++key}-${Date.now()}`) =>
    http().post('/api/payments/intents').set('Authorization', `Bearer ${token}`).set('Idempotency-Key', idempotencyKey).send({ bookingId: BOOKING_ID });
  const outbox = () => app.get(DataSource).getRepository(OutboxEvent).find();
  const payment = (id: string) => app.get(DataSource).getRepository(Payment).findOneByOrFail({ id });

  let eventSeq = 0;
  const webhook = (type: string, intentId: string, opts: { id?: string; secret?: string; timestamp?: number } = {}) => {
    const payload = JSON.stringify({ id: opts.id ?? `evt_${++eventSeq}`, object: 'event', type, data: { object: { id: intentId, object: 'payment_intent' } } });
    const header = signer.webhooks.generateTestHeaderString({ payload, secret: opts.secret ?? WEBHOOK_SECRET, timestamp: opts.timestamp });
    return http().post('/api/payments/webhooks/stripe').set('Content-Type', 'application/json').set('Stripe-Signature', header).send(payload);
  };

  beforeEach(async () => {
    upstream = await startUpstream();
    upstream.bookings.set(BOOKING_ID, heldBooking());
    stripe = await startFakeStripe();
    const tokens = await makeTokens();
    [alice, bob] = await Promise.all([tokens.sign('alice', ['CUSTOMER']), tokens.sign('bob', ['CUSTOMER'])]);
    app = await makeApp(upstream.url, tokens.verifier, {
      PAYMENT_PROVIDER: 'stripe',
      STRIPE_SECRET_KEY: 'sk_test_fake',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_fake',
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      STRIPE_API_BASE: stripe.url,
    });
  });

  afterEach(async () => {
    await app.close();
    await Promise.all([new Promise((r) => upstream.server.close(r)), new Promise((r) => stripe.server.close(r))]);
  });

  it('tells the checkout to use Stripe Elements, and refuses raw card numbers', async () => {
    await http().get('/api/payments/config').set('Authorization', `Bearer ${alice}`).expect(200, { provider: 'stripe', publishableKey: 'pk_test_fake' });
    await http().post('/api/payments').set('Authorization', `Bearer ${alice}`).set('Idempotency-Key', 'card-attempt-1')
      .send({ bookingId: BOOKING_ID, card: VISA_OK }).expect(409);
  });

  it('creates one PaymentIntent for the booking amount and resumes it on reload', async () => {
    const first = await createIntent().expect(201);
    expect(first.body).toMatchObject({ status: 'pending', amount: 170000, currency: 'MAD', clientSecret: 'pi_1_secret_abc', publishableKey: 'pk_test_fake' });
    const intent = stripe.intents.get('pi_1')!;
    expect(intent).toMatchObject({ amount: 170000, currency: 'mad', metadata: { bookingId: BOOKING_ID, bookingReference: 'SH-ABCDEFGH', paymentId: first.body.id } });

    const again = await createIntent().expect(201); // new key (page reloaded)
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.clientSecret).toBe('pi_1_secret_abc');
    expect(stripe.calls.filter((c) => c === 'POST /v1/payment_intents')).toHaveLength(1);
    // The client secret is never stored.
    expect(JSON.stringify(await app.get(DataSource).query('SELECT * FROM payments'))).not.toContain('secret');
  });

  it('only creates intents for the traveller’s own held bookings', async () => {
    await createIntent(bob).expect(404);
    upstream.bookings.set(BOOKING_ID, heldBooking({ status: 'confirmed' }));
    await createIntent().expect(409);
  });

  it('reports Stripe outages without leaving a pending payment behind', async () => {
    stripe.failNext();
    const res = await createIntent().expect(502);
    expect(res.body.message).toMatch(/not charged/);
    expect((await app.get(DataSource).getRepository(Payment).find())[0]).toMatchObject({ status: 'failed', failureCode: 'provider_error' });
    await createIntent().expect(201);
  });

  it('accepts only webhooks signed with the secret, and recent ones', async () => {
    await createIntent().expect(201);
    stripe.succeed('pi_1');
    await webhook('payment_intent.succeeded', 'pi_1', { secret: 'whsec_wrong' }).expect(400);
    await webhook('payment_intent.succeeded', 'pi_1', { timestamp: Math.floor(Date.now() / 1000) - 600 }).expect(400);
    await http().post('/api/payments/webhooks/stripe').set('Content-Type', 'application/json')
      .send({ id: 'evt_forged', type: 'payment_intent.succeeded', data: { object: { id: 'pi_1', object: 'payment_intent' } } }).expect(400);
    expect(await outbox()).toHaveLength(0);
  });

  it('confirms the payment from the signed webhook, once per event', async () => {
    const { body } = await createIntent().expect(201);
    stripe.succeed('pi_1');
    const res = await webhook('payment_intent.succeeded', 'pi_1', { id: 'evt_ok' }).expect(200);
    expect(res.body.outcome).toBe('processed');
    expect(await payment(body.id)).toMatchObject({ status: 'succeeded', cardBrand: 'visa', cardLast4: '4242', providerReference: 'pi_1' });
    const events = await outbox();
    expect(events.map((e) => e.type)).toEqual(['payment.succeeded']);
    expect(events[0].payload).toMatchObject({ paymentId: body.id, bookingId: BOOKING_ID, amount: 170000, currency: 'MAD' });

    expect((await webhook('payment_intent.succeeded', 'pi_1', { id: 'evt_ok' }).expect(200)).body.outcome).toBe('duplicate');
    expect((await webhook('payment_intent.succeeded', 'pi_1').expect(200)).body.outcome).toBe('processed');
    expect(await outbox()).toHaveLength(1);
    expect((await webhook('charge.updated', 'pi_1').expect(200)).body.outcome).toBe('ignored');
  });

  it('trusts Stripe’s intent, not the event: a forged-looking succeeded event for an unpaid intent changes nothing', async () => {
    const { body } = await createIntent().expect(201);
    await webhook('payment_intent.succeeded', 'pi_1').expect(200);
    expect((await payment(body.id)).status).toBe('pending');
    expect(await outbox()).toHaveLength(0);
  });

  it('records a declined card and lets the traveller try again on the same intent', async () => {
    const { body } = await createIntent().expect(201);
    stripe.decline('pi_1');
    await webhook('payment_intent.payment_failed', 'pi_1').expect(200);
    expect(await payment(body.id)).toMatchObject({ status: 'pending', failureCode: 'insufficient_funds' });
    const list = await http().get(`/api/payments?bookingId=${BOOKING_ID}`).set('Authorization', `Bearer ${alice}`).expect(200);
    expect(list.body.items[0]).toMatchObject({ status: 'pending', failureCode: 'insufficient_funds' });

    stripe.succeed('pi_1');
    await webhook('payment_intent.succeeded', 'pi_1').expect(200);
    expect(await payment(body.id)).toMatchObject({ status: 'succeeded', failureCode: null });
  });

  it('cancels an unpaid intent when the hold expires, but never one already paid', async () => {
    const service = app.get(PaymentsService);
    const { body } = await createIntent().expect(201);
    const expired = (id: string) => Buffer.from(JSON.stringify({ eventId: id, type: 'booking.expired', version: 1, payload: { bookingId: BOOKING_ID } }));
    expect(await handleBookingEvent(service, expired('e1'), 0)).toBe('ack');
    expect(stripe.intents.get('pi_1')!.status).toBe('canceled');
    expect(await payment(body.id)).toMatchObject({ status: 'failed', failureCode: 'hold_expired' });

    // A new hold, paid at the very last second.
    const second = await createIntent().expect(201);
    stripe.succeed('pi_2');
    expect(await handleBookingEvent(service, expired('e2'), 0)).toBe('ack');
    expect((await payment(second.body.id)).status).toBe('pending');
    await webhook('payment_intent.succeeded', 'pi_2').expect(200);
    expect((await payment(second.body.id)).status).toBe('succeeded'); // the booking API will reject it and the saga refunds it
  });

  it('refunds through Stripe with an idempotency key per event', async () => {
    const service = app.get(PaymentsService);
    const { body } = await createIntent().expect(201);
    stripe.succeed('pi_1');
    await webhook('payment_intent.succeeded', 'pi_1').expect(200);
    const cancelled = Buffer.from(JSON.stringify({ eventId: 'c1', type: 'booking.cancelled', version: 1, payload: { paymentId: body.id, refundAmount: 85000, cancelledBy: 'customer' } }));
    expect(await handleBookingEvent(service, cancelled, 0)).toBe('ack');
    expect(await handleBookingEvent(service, cancelled, 0)).toBe('ack');
    expect(stripe.refunds).toEqual([{ payment_intent: 'pi_1', amount: 85000, idempotencyKey: 'refund-c1' }]);
    expect(await payment(body.id)).toMatchObject({ status: 'partially_refunded', refundedAmount: 85000 });
  });
});

describe('Stripe configuration', () => {
  const base = { NODE_ENV: 'test', PAYMENTS_CLIENT_SECRET: SERVICE_SECRET, PAYMENT_PROVIDER: 'stripe' };

  it('refuses live keys and missing secrets', () => {
    expect(() => loadConfig({ ...base, STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_PUBLISHABLE_KEY: 'pk_live_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' })).toThrow(/test key/);
    expect(() => loadConfig({ ...base, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' })).toThrow(/STRIPE_WEBHOOK_SECRET/);
    expect(() => loadConfig({ ...base, PAYMENT_PROVIDER: 'paypal' })).toThrow(/simulated or stripe/);
    expect(loadConfig({ NODE_ENV: 'test' }).provider).toBe('simulated');
  });

  it('the webhook endpoint does not exist with the simulated provider', async () => {
    const upstream = await startUpstream();
    const tokens = await makeTokens();
    const app = await makeApp(upstream.url, tokens.verifier);
    await request(app.getHttpServer()).post('/api/payments/webhooks/stripe').set('Stripe-Signature', 't=1,v1=x').set('Content-Type', 'application/json').send('{}').expect(404);
    await app.close();
    await new Promise((r) => upstream.server.close(r));
  });
});
