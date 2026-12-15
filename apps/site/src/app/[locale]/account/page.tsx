import type { Metadata } from 'next';
import { MyBookings } from '@/components/MyBookings';
import { isLocale, Locale, t } from '@/lib/i18n';
import { pricer } from '@/lib/prefs';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: t(isLocale(locale) ? locale : 'fr').account.title, robots: { index: false } };
}

export default async function Account({ params }: Props) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  const { currency, rates } = await pricer(locale);
  return (
    <div className="container" style={{ maxWidth: 860 }}>
      <h1 style={{ marginTop: 28 }}>{t(locale).account.title}</h1>
      <MyBookings locale={locale} currency={currency} rates={rates} />
    </div>
  );
}
