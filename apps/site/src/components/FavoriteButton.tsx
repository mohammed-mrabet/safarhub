'use client';

import { useEffect, useState } from 'react';
import { Locale } from '@/lib/i18n';
import { x } from '@/lib/i18n-extra';
import { api, useSession } from '@/lib/session';

/** Heart toggle on a property page; the list lives on the account page. */
export function FavoriteButton({ locale, propertyId }: { locale: Locale; propertyId: string }) {
  const f = x(locale).favorites;
  const { user, ready } = useSession();
  const [saved, setSaved] = useState<boolean | null>(null);

  useEffect(() => {
    if (!user) return;
    void api<{ items: { id: string }[] }>(`/api/favorites?locale=${locale}`)
      .then((res) => setSaved(res.items.some((p) => p.id === propertyId)))
      .catch(() => setSaved(false));
  }, [user, locale, propertyId]);

  if (!ready) return null;
  if (!user) return <a className="btn secondary" href={`/${locale}/login?next=${encodeURIComponent(`/${locale}/account`)}`}>♡ {f.add}</a>;

  async function toggle() {
    const next = !saved;
    setSaved(next);
    try {
      await api(`/api/favorites/${propertyId}`, { method: next ? 'PUT' : 'DELETE' });
    } catch {
      setSaved(!next);
    }
  }

  return (
    <button type="button" className="btn secondary" aria-pressed={saved === true} disabled={saved === null} onClick={() => void toggle()}>
      {saved ? `♥ ${f.remove}` : `♡ ${f.add}`}
    </button>
  );
}
