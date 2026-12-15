import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { HeaderActions } from '@/components/HeaderActions';
import { dir, isLocale, LOCALES, t } from '@/lib/i18n';
import { currency, pricer } from '@/lib/prefs';
import { SessionProvider } from '@/lib/session';
import '../globals.css';
import s from './layout.module.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const d = t(isLocale(locale) ? locale : 'fr');
  return {
    title: { default: `${d.brand} — ${d.tagline}`, template: `%s · ${d.brand}` },
    description: d.heroText,
    icons: { icon: '/icon.svg' },
    alternates: { languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}`])) },
  };
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  await headers(); // per-request rendering: the CSP nonce is applied to Next.js scripts
  const d = t(locale);
  const cur = await currency();
  const { rates } = await pricer(locale);

  return (
    <html lang={locale} dir={dir(locale)}>
      <body>
        <SessionProvider>
          <header className={s.header}>
            <div className={`container ${s.bar}`}>
              <Link href={`/${locale}`} className={s.brand}>
                <span className={`${s.logo} zellige`} aria-hidden="true" />
                {d.brand}
              </Link>
              <nav className={s.nav} aria-label="Navigation">
                <Link href={`/${locale}/hotels`}>{d.nav.stays}</Link>
                <Link href={`/${locale}/excursions`}>{d.nav.excursions}</Link>
              </nav>
              <span className="spacer" />
              <HeaderActions locale={locale} currency={cur} />
            </div>
          </header>
          <main className={s.main}>{children}</main>
          <footer className={s.footer}>
            <div className="container row">
              <span>© {d.brand}</span>
              <span className="muted">{d.demo}</span>
              <span className="spacer" />
              <span className="muted small">{d.currencyNote(rates.date)}</span>
              <Link href={`/${locale}/privacy`}>{d.privacy}</Link>
            </div>
          </footer>
        </SessionProvider>
      </body>
    </html>
  );
}
