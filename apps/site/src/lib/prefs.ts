import 'server-only';
import { cookies } from 'next/headers';
import { Currency, isCurrency, priceLabel, ratesFromEnv } from './money';
import type { Locale } from './i18n';

export async function currency(): Promise<Currency> {
  const value = (await cookies()).get('currency')?.value;
  return isCurrency(value) ? value : 'MAD';
}

/** A price formatter bound to the visitor's language and currency. */
export async function pricer(locale: Locale) {
  const cur = await currency();
  const rates = ratesFromEnv();
  return { currency: cur, rates, price: (centimes: number) => priceLabel(centimes, cur, locale, rates) };
}
