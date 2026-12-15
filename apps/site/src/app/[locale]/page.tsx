import Link from 'next/link';
import { CityArt } from '@/components/CityArt';
import { SearchForm } from '@/components/SearchForm';
import { catalog } from '@/lib/api';
import { isLocale, Locale, t } from '@/lib/i18n';
import { pricer } from '@/lib/prefs';
import s from './page.module.css';

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  const d = t(locale);
  const { price } = await pricer(locale);
  const [destinations, excursions] = await Promise.all([catalog.destinations(locale), catalog.excursions(locale, {})]);
  const cities = destinations?.items ?? [];

  return (
    <>
      <section className={`zellige ${s.hero}`}>
        <div className={`container ${s.heroInner}`}>
          <h1>{d.heroTitle}</h1>
          <p className={s.lead}>{d.heroText}</p>
          <SearchForm locale={locale} cities={cities.map((c) => c.city)} />
        </div>
      </section>

      <section className="container" aria-labelledby="dest">
        <h2 id="dest" className={s.sectionTitle}>{d.destinations}</h2>
        <div className="grid">
          {cities.map((c) => (
            <Link key={c.city} href={`/${locale}/hotels?city=${encodeURIComponent(c.city)}`} className={`card ${s.dest}`}>
              <CityArt city={c.city} label={c.city} />
              <div className="pad small muted">
                {d.stays(c.properties)} · {d.tours(c.excursions)}
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="container" aria-labelledby="tours">
        <h2 id="tours" className={s.sectionTitle}>{d.nav.excursions}</h2>
        <div className="grid">
          {(excursions?.items ?? []).slice(0, 4).map((e) => (
            <Link key={e.id} href={`/${locale}/excursions/${e.slug}`} className={`card ${s.dest}`}>
              <CityArt city={e.city} />
              <div className="pad stack">
                <h3>{e.title}</h3>
                <span className="muted small">{e.city} · {d.duration(e.durationHours)}</span>
                <span className="price">{price(e.priceAdult)} <small>{d.perAdult}</small></span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
