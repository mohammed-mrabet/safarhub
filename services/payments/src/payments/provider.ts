import { randomBytes } from 'node:crypto';

export interface Card {
  number: string;
  expMonth: number;
  expYear: number;
  cvc: string;
}

export type ChargeResult =
  | { ok: true; reference: string; brand: string; last4: string }
  | { ok: false; code: DeclineCode; brand: string; last4: string };

export type DeclineCode = 'card_declined' | 'insufficient_funds' | 'expired_card' | 'incorrect_cvc' | 'not_a_test_card';

/**
 * What the platform needs from a payment provider. Swapping the simulated
 * provider for a real one (Stripe, CMI…) means implementing these two methods;
 * with a real provider the card would be tokenised in the browser and never
 * reach our servers at all.
 */
export interface PaymentProvider {
  readonly name: string;
  /** 'direct': the card reaches this service (simulated mode only); 'intent': it is collected by the provider in the browser. */
  readonly mode: 'direct' | 'intent';
  charge(card: Card, amount: number, currency: string, idempotencyKey: string): Promise<ChargeResult>;
  refund(reference: string, amount: number, idempotencyKey: string): Promise<{ reference: string }>;
}

export interface IntentState {
  reference: string;
  status: 'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'requires_capture' | 'canceled' | 'succeeded';
  clientSecret: string | null;
  amount: number;
  currency: string;
  brand: string | null;
  last4: string | null;
  failureCode: string | null;
}

/** Providers whose card form runs in the browser (Stripe Elements): the card never reaches SafarHub. */
export interface IntentProvider extends PaymentProvider {
  readonly mode: 'intent';
  readonly publishableKey: string;
  createIntent(amount: number, currency: string, metadata: Record<string, string>, idempotencyKey: string): Promise<IntentState>;
  retrieveIntent(reference: string): Promise<IntentState>;
  cancelIntent(reference: string): Promise<void>;
}

export const isIntentProvider = (p: PaymentProvider): p is IntentProvider => p.mode === 'intent';

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export function luhnValid(number: string): boolean {
  if (!/^\d{12,19}$/.test(number)) return false;
  let sum = 0;
  for (let i = 0; i < number.length; i++) {
    let digit = Number(number[number.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function cardBrand(number: string): string {
  if (/^4/.test(number)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(number)) return 'mastercard';
  if (/^3[47]/.test(number)) return 'amex';
  return 'card';
}

/**
 * Test-mode provider: no money moves. Only the documented test numbers work,
 * so a real card number typed by mistake is refused, never "charged".
 */
export class SimulatedProvider implements PaymentProvider {
  readonly name = 'simulated';
  readonly mode = 'direct' as const;

  static readonly TEST_CARDS: Record<string, DeclineCode | null> = {
    '4242424242424242': null,
    '5555555555554444': null,
    '4000000000000002': 'card_declined',
    '4000000000009995': 'insufficient_funds',
    '4000000000000069': 'expired_card',
    '4000000000000127': 'incorrect_cvc',
  };

  async charge(card: Card): Promise<ChargeResult> {
    const brand = cardBrand(card.number);
    const last4 = card.number.slice(-4);
    if (!(card.number in SimulatedProvider.TEST_CARDS)) return { ok: false, code: 'not_a_test_card', brand, last4 };
    const decline = SimulatedProvider.TEST_CARDS[card.number];
    if (decline) return { ok: false, code: decline, brand, last4 };
    return { ok: true, reference: `sim_ch_${randomBytes(12).toString('hex')}`, brand, last4 };
  }

  async refund(): Promise<{ reference: string }> {
    return { reference: `sim_re_${randomBytes(12).toString('hex')}` };
  }
}
