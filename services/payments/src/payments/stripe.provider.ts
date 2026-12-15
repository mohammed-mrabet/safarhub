import Stripe from 'stripe';
import { ChargeResult, IntentProvider, IntentState } from './provider';

export interface StripeSettings {
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  /** Only for tests or stripe-mock: another base URL for the Stripe API. */
  apiBase?: string;
}

/**
 * Stripe in test mode. The card form is Stripe's (Payment Element, in an
 * iframe on the site): card numbers never reach SafarHub, which only sees the
 * PaymentIntent. The outcome arrives through a signed webhook (see
 * StripeWebhookController), never from the browser.
 */
export class StripeProvider implements IntentProvider {
  readonly name = 'stripe';
  readonly mode = 'intent' as const;
  readonly publishableKey: string;
  private readonly stripe: Stripe;

  constructor(private readonly settings: StripeSettings) {
    this.publishableKey = settings.publishableKey;
    const base = settings.apiBase ? new URL(settings.apiBase) : null;
    this.stripe = new Stripe(settings.secretKey, {
      maxNetworkRetries: 2,
      timeout: 10_000,
      telemetry: false,
      ...(base ? { host: base.hostname, port: Number(base.port || (base.protocol === 'https:' ? 443 : 80)), protocol: base.protocol.replace(':', '') as 'http' | 'https' } : {}),
    });
  }

  async charge(): Promise<ChargeResult> {
    throw new Error('With Stripe, cards are collected by Stripe Elements: create a PaymentIntent instead');
  }

  async createIntent(amount: number, currency: string, metadata: Record<string, string>, idempotencyKey: string): Promise<IntentState> {
    const intent = await this.stripe.paymentIntents.create(
      {
        amount,
        currency: currency.toLowerCase(),
        metadata,
        description: `SafarHub ${metadata.bookingReference ?? ''}`.trim(),
        // Cards only: the demo has no redirect-based methods to follow up on.
        payment_method_types: ['card'],
      },
      { idempotencyKey: `create-${idempotencyKey}` },
    );
    return toState(intent);
  }

  async retrieveIntent(reference: string): Promise<IntentState> {
    return toState(await this.stripe.paymentIntents.retrieve(reference, { expand: ['latest_charge'] }));
  }

  async cancelIntent(reference: string): Promise<void> {
    await this.stripe.paymentIntents.cancel(reference);
  }

  async refund(reference: string, amount: number, idempotencyKey: string): Promise<{ reference: string }> {
    const refund = await this.stripe.refunds.create({ payment_intent: reference, amount }, { idempotencyKey: `refund-${idempotencyKey}` });
    return { reference: refund.id };
  }

  /** Throws when the signature is wrong or older than five minutes (replay). */
  verifyWebhook(rawBody: Buffer, signature: string): Stripe.Event {
    return this.stripe.webhooks.constructEvent(rawBody, signature, this.settings.webhookSecret, 300);
  }
}

export function toState(intent: Stripe.PaymentIntent): IntentState {
  const charge = typeof intent.latest_charge === 'object' && intent.latest_charge ? intent.latest_charge : null;
  const card = charge?.payment_method_details?.card ?? null;
  const error = intent.last_payment_error;
  return {
    reference: intent.id,
    status: intent.status,
    clientSecret: intent.client_secret,
    amount: intent.amount,
    currency: intent.currency.toUpperCase(),
    brand: card?.brand ?? null,
    last4: card?.last4 ?? null,
    failureCode: error ? String(error.decline_code ?? error.code ?? 'card_declined').slice(0, 40) : null,
  };
}
