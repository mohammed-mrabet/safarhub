import type { Locale } from './i18n';

export const CURRENCIES = ['MAD', 'EUR', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

/**
 * Indicative exchange rates (MAD for one unit of the currency). Prices are
 * defined and charged in MAD; EUR and USD are display conversions only.
 * Defaults: approximate rates of early December 2026, to be updated through
 * the environment (RATE_EUR_MAD, RATE_USD_MAD, RATES_DATE).
 */
export interface Rates {
  EUR: number;
  USD: number;
  date: string;
}

export function ratesFromEnv(env: Record<string, string | undefined> = process.env): Rates {
  const num = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return { EUR: num(env.RATE_EUR_MAD, 11.02), USD: num(env.RATE_USD_MAD, 9.92), date: env.RATES_DATE ?? '2026-12-10' };
}

const INTL: Record<Locale, string> = { fr: 'fr-MA', en: 'en-GB', ar: 'ar-MA' };

/** Formats an amount given in centimes of MAD, converted to the chosen currency. */
export function formatPrice(centimes: number, currency: Currency, locale: Locale, rates: Rates): string {
  const mad = centimes / 100;
  const value = currency === 'MAD' ? mad : mad / rates[currency];
  return new Intl.NumberFormat(INTL[locale], {
    style: 'currency',
    currency,
    // Converted amounts are approximate: no false precision.
    maximumFractionDigits: currency === 'MAD' ? 2 : 0,
    minimumFractionDigits: currency === 'MAD' && !Number.isInteger(mad) ? 2 : 0,
  }).format(value);
}

/** "Approximately" prefix for converted amounts. */
export function priceLabel(centimes: number, currency: Currency, locale: Locale, rates: Rates): string {
  const formatted = formatPrice(centimes, currency, locale, rates);
  return currency === 'MAD' ? formatted : `≈ ${formatted}`;
}
