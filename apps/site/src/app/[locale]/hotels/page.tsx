import type { Metadata } from 'next';
import Link from 'next/link';
import { CityArt } from '@/components/CityArt';
import { SearchForm } from '@/components/SearchForm';
import { catalog, cleanQuery } from '@/lib/api';
import { isLocale, Locale, t } from '@/lib/i18n';
import { pricer } from '@/lib/prefs';
import s from '../listing.module.css';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: t(isLocale(locale) ? locale : 'fr').nav.stays };
}

export default async function Hotels({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  const d = t(locale);
  const q = cleanQuery(await searchParams);
  const { price } = await pricer(locale);
  const [result, destinations] = await Promise.all([catalog.properties(locale, q), catalog.destinations(locale)]);
  const nights = q.checkIn && q.checkOut ? Math.round((Date.parse(q.checkOut) - Date.parse(q.checkIn)) / 86_400_000) : 0;
  const keep = new URLSearchParams(Object.entries({ checkIn: q.checkIn, checkOut: q.checkOut, guests: q.guests }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="container">
      <div className={s.searchBar}>
        <SearchForm locale={locale} cities={(destinations?.items ?? []).map((c) => c.city)} initial={q} />
      </div>
      <h1 className={s.title}>{result ? d.results(result.total) : d.noResults}</h1>
      {!nights && <p className="notice">{d.chooseDates}</p>}
      {result && result.total === 0 && <p className="muted">{d.noResults}</p>}
      <ul className={s.list}>
        {(result?.items ?? []).map((p) => (
          <li key={p.id} className={`card ${s.item}`}>
            <CityArt city={p.city} />
            <div className={s.body}>
              <div className="row">
                <span className="badge">{d.types[p.type] ?? p.type}</span>
                {p.stars ? <span className="muted small">{d.stars(p.stars)}</span> : null}
              </div>
              <h2 className={s.name}><Link href={`/${locale}/hotels/${p.slug}${keep ? `?${keep}` : ''}`}>{p.name}</Link></h2>
              <p className="muted small">{p.city} · {d.policy[p.cancellationPolicy]}</p>
              <ul className="tags">{p.amenities.slice(0, 5).map((a) => <li key={a}>{d.amenities[a] ?? a}</li>)}</ul>
            </div>
            <div className={s.priceBox}>
              {p.totalPrice !== null ? (
                <>
                  <span className="price">{price(p.totalPrice)}</span>
                  <span className="muted small">{d.totalFor(nights)}</span>
                </>
              ) : p.fromPrice !== null ? (
                <>
                  <span className="muted small">{d.from}</span>
                  <span className="price">{price(p.fromPrice)} <small>{d.perNight}</small></span>
                </>
              ) : null}
              <Link className="btn" href={`/${locale}/hotels/${p.slug}${keep ? `?${keep}` : ''}`}>{d.book}</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
