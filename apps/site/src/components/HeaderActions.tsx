'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LANGUAGE_NAMES, Locale, LOCALES, t } from '@/lib/i18n';
import { CURRENCIES, Currency } from '@/lib/money';
import { useSession } from '@/lib/session';

export function HeaderActions({ locale, currency }: { locale: Locale; currency: Currency }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, ready, logout } = useSession();
  const d = t(locale);
  const rest = pathname.replace(/^\/(fr|en|ar)/, '');

  function setCurrency(value: string) {
    document.cookie = `currency=${value}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }

  return (
    <div className="row">
      <label className="visually-hidden" htmlFor="currency">Currency</label>
      <select id="currency" aria-label="Devise / Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <nav aria-label="Langue / Language" className="row">
        {LOCALES.map((l) => (
          <Link key={l} href={`/${l}${rest}`} hrefLang={l} lang={l} aria-current={l === locale ? 'true' : undefined}
            style={{ fontWeight: l === locale ? 800 : 500, textDecoration: l === locale ? 'none' : undefined }}>
            {LANGUAGE_NAMES[l]}
          </Link>
        ))}
      </nav>
      {ready && (user ? (
        <>
          <Link href={`/${locale}/account`}>{d.nav.account}</Link>
          <button type="button" className="btn secondary" onClick={() => void logout().then(() => router.refresh())}>{d.nav.signOut}</button>
        </>
      ) : (
        <Link className="btn secondary" href={`/${locale}/login?next=${encodeURIComponent(pathname)}`}>{d.nav.signIn}</Link>
      ))}
    </div>
  );
}
