import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CityArt } from '@/components/CityArt';
import { Reviews } from '@/components/Reviews';
import { catalog } from '@/lib/api';
import { colon, isLocale, Locale, t } from '@/lib/i18n';
import { pricer } from '@/lib/prefs';
import s from '../../detail.module.css';

type Props = { params: Promise<{ locale: string; slug: string }> };

const INTL = { fr: 'fr-MA', en: 'en-GB', ar: 'ar-MA' } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const e = await catalog.excursion(isLocale(locale) ? locale : 'fr', slug);
  return { title: e?.title ?? 'SafarHub' };
}

export default async function ExcursionPage({ params }: Props) {
  const { locale: raw, slug } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  const d = t(locale);
  const excursion = await catalog.excursion(locale, slug);
  if (!excursion) notFound();
  const { price } = await pricer(locale);
  const when = new Intl.DateTimeFormat(INTL[locale], { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Casablanca' });

  return (
    <div className="container">
      <div className={s.hero}><CityArt city={excursion.city} label={excursion.city} tall /></div>
      <div className={s.layout}>
        <article className="stack">
          <h1>{excursion.title}</h1>
          <p className="muted">{excursion.city} · {d.duration(excursion.durationHours)}</p>
          <p>{excursion.description}</p>
          <ul className="tags">{excursion.includes.map((i) => <li key={i}>{d.includes[i] ?? i}</li>)}</ul>
          <p className="small muted">
            {d.meetingPoint}{colon(locale)}{excursion.meetingPoint}<br />
            {d.policy[excursion.cancellationPolicy]}
          </p>
          <p className="price">{price(excursion.priceAdult)} <small>{d.perAdult} · {price(excursion.priceChild)} / {d.child}</small></p>

          <h2>{d.departures}</h2>
          {(excursion.departures ?? []).length === 0 && <p className="muted">{d.noDepartures}</p>}
          <ul className={s.departures}>
            {(excursion.departures ?? []).map((dep) => (
              <li key={dep.id} className={`card pad ${s.departure}`}>
                <div className="stack" style={{ gap: 2 }}>
                  <strong>{when.format(new Date(dep.startsAt))}</strong>
                  <span className={`badge ${dep.seatsLeft === 0 ? 'bad' : dep.seatsLeft <= 3 ? 'warn' : 'ok'}`}>{d.seats(dep.seatsLeft)}</span>
                </div>
                {dep.seatsLeft > 0 && (
                  <Link className="btn" href={`/${locale}/checkout?type=excursion&departureId=${dep.id}&excursion=${excursion.slug}`}>{d.book}</Link>
                )}
              </li>
            ))}
          </ul>

          <Reviews locale={locale} block={excursion.reviews} />
        </article>
      </div>
    </div>
  );
}
