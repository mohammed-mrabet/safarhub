'use client';

import { useEffect, useState } from 'react';
import { Locale } from '@/lib/i18n';
import { x } from '@/lib/i18n-extra';
import { api, useSession } from '@/lib/session';

interface Favorite { id: string; slug: string; name: string; city: string }

export function MyFavorites({ locale }: { locale: Locale }) {
  const f = x(locale).favorites;
  const { user } = useSession();
  const [items, setItems] = useState<Favorite[] | null>(null);

  useEffect(() => {
    if (user) void api<{ items: Favorite[] }>(`/api/favorites?locale=${locale}`).then((r) => setItems(r.items)).catch(() => setItems([]));
  }, [user, locale]);

  if (!user || items === null) return null;
  return (
    <section className="stack" aria-labelledby="favorites">
      <h2 id="favorites">{f.title}</h2>
      {items.length === 0 ? <p className="muted">{f.empty}</p> : (
        <ul className="tags">
          {items.map((p) => <li key={p.id}><a href={`/${locale}/hotels/${p.slug}`}>{p.name}</a> · {p.city}</li>)}
        </ul>
      )}
    </section>
  );
}
