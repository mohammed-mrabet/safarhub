import type { Metadata } from 'next';
import Link from 'next/link';
import { CityArt } from '@/components/CityArt';
import { catalog, cleanQuery } from '@/lib/api';
import { isLocale, Locale, t } from '@/lib/i18n';
import { pricer } from '@/lib/prefs';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: t(isLocale(locale) ? locale : 'fr').nav.excursions };
}

export default async function Excursions({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  const d = t(locale);
  const q = cleanQuery(await searchParams);
  const { price } = await pricer(locale);
  const [list, destinations] = await Promise.all([catalog.excursions(locale, { city: q.city }), catalog.destinations(locale)]);

  return (
    <div className="container">
      <h1 style={{ marginTop: 28 }}>{d.nav.excursions}</h1>
      <nav className="row" aria-label={d.search.city}>
        <Link href={`/${locale}/excursions`} aria-current={!q.city ? 'true' : undefined}>{d.search.anyCity}</Link>
        {(destinations?.items ?? []).filter((c) => c.excursions > 0).map((c) => (
          <Link key={c.city} href={`/${locale}/excursions?city=${encodeURIComponent(c.city)}`} aria-current={q.city === c.city ? 'true' : undefined}>{c.city}</Link>
        ))}
      </nav>
      <div className="grid" style={{ marginTop: 20 }}>
        {(list?.items ?? []).map((e) => (
          <Link key={e.id} href={`/${locale}/excursions/${e.slug}`} className="card" style={{ textDecoration: 'none', color: 'inherit', overflow: 'hidden' }}>
            <CityArt city={e.city} />
            <div className="pad stack">
              <h2 style={{ fontSize: '1.15rem' }}>{e.title}</h2>
              <span className="muted small">{e.city} · {d.duration(e.durationHours)}</span>
              <ul className="tags">{e.includes.slice(0, 4).map((i) => <li key={i}>{d.includes[i] ?? i}</li>)}</ul>
              <span className="price">{price(e.priceAdult)} <small>{d.perAdult}</small></span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
