import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoginPanel } from '@/components/LoginPanel';
import { isLocale, Locale, t } from '@/lib/i18n';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: t(isLocale(locale) ? locale : 'fr').auth.signIn, robots: { index: false } };
}

export default async function Login({ params }: Props) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  return (
    <div className="container" style={{ display: 'grid', placeItems: 'center', paddingTop: 40 }}>
      <Suspense><LoginPanel locale={locale} /></Suspense>
    </div>
  );
}
