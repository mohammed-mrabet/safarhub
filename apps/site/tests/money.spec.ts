import { describe, expect, it } from 'vitest';
import { formatPrice, isCurrency, priceLabel, ratesFromEnv } from '../src/lib/money';

const rates = { EUR: 11, USD: 10, date: '2026-12-10' };
/** Intl uses non-breaking spaces between amount and currency. */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('prices', () => {
  it('shows MAD exactly and converts to EUR and USD without false precision', () => {
    expect(plain(formatPrice(170000, 'MAD', 'en', rates))).toBe('MAD 1,700'); // whole dirhams: no decimals
    expect(plain(formatPrice(170050, 'MAD', 'en', rates))).toBe('MAD 1,700.50');
    expect(formatPrice(170000, 'EUR', 'en', rates)).toBe('€155');
    expect(formatPrice(170000, 'USD', 'en', rates)).toBe('US$170');
  });

  it('marks converted prices as approximate', () => {
    expect(priceLabel(170000, 'USD', 'en', rates)).toBe('≈ US$170');
    expect(priceLabel(170000, 'MAD', 'en', rates)).not.toContain('≈');
  });

  it('reads rates from the environment, ignoring invalid values', () => {
    expect(ratesFromEnv({ RATE_EUR_MAD: '10.5', RATE_USD_MAD: 'abc', RATES_DATE: '2027-01-02' })).toEqual({ EUR: 10.5, USD: 9.92, date: '2027-01-02' });
    expect(isCurrency('USD')).toBe(true);
    expect(isCurrency('GBP')).toBe(false);
  });
});
