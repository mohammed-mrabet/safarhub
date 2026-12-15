import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CityArt } from '@/components/CityArt';
import { FavoriteButton } from '@/components/FavoriteButton';
import { Reviews } from '@/components/Reviews';
import { catalog, cleanQuery } from '@/lib/api';
import { isLocale, Locale, t } from '@/lib/i18n';
import { pricer } from '@/lib/prefs';
import s from '../../detail.module.css';

type Props = { params: Promise<{ locale: string; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const p = await catalog.property(isLocale(locale) ? locale : 'fr', slug, {});
  return { title: p?.name ?? 'SafarHub' };
}

export default async function Property({ params, searchParams }: Props) {
  const { locale: raw, slug } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  const d = t(locale);
  const q = cleanQuery(await searchParams);
  const property = await catalog.property(locale, slug, { checkIn: q.checkIn, checkOut: q.checkOut });
  if (!property) notFound();
  const { price } = await pricer(locale);
  const nights = q.checkIn && q.checkOut ? Math.round((Date.parse(q.checkOut) - Date.parse(q.checkIn)) / 86_400_000) : 0;
  const guests = q.guests ?? '2';

  return (
    <div className="container">
      <div className={s.hero}>
        <CityArt city={property.city} label={property.city} tall />
      </div>
      <div className={s.layout}>
        <article className="stack">
          <div className="row">
            <span className="badge">{d.types[property.type] ?? property.type}</span>
            {property.stars ? <span className="muted small">{d.stars(property.stars)}</span> : null}
          </div>
          <div className="row">
            <h1 style={{ margin: 0 }}>{property.name}</h1>
            <span className="spacer" />
            <FavoriteButton locale={locale} propertyId={property.id} />
          </div>
          <p className="muted">{property.address}</p>
          <p>{property.description}</p>
          <ul className="tags">{property.amenities.map((a) => <li key={a}>{d.amenities[a] ?? a}</li>)}</ul>
          <p className="small muted">
            {d.checkInOut(property.checkInTime, property.checkOutTime)}<br />
            {d.policy[property.cancellationPolicy]}<br />
            {d.touristTax(price(property.touristTaxPerAdultNight))}
          </p>

          <h2 id="rooms">{d.rooms}</h2>
          {!nights && (
            <form className={`card pad ${s.dates}`} method="get" action={`/${locale}/hotels/${property.slug}`}>
              <p className="notice">{d.chooseDates}</p>
              <label>{d.search.checkIn}<input type="date" name="checkIn" required /></label>
              <label>{d.search.checkOut}<input type="date" name="checkOut" required /></label>
              <label>{d.search.guests}<input type="number" name="guests" min={1} max={12} defaultValue={2} /></label>
              <button className="btn" type="submit">{d.search.submit}</button>
            </form>
          )}
          <ul className={s.rooms}>
            {property.roomTypes.map((r) => {
              const bookable = nights > 0 && (r.available ?? 0) > 0 && r.totalPrice !== null;
              const href = `/${locale}/checkout?type=stay&roomTypeId=${r.id}&property=${property.slug}&checkIn=${q.checkIn}&checkOut=${q.checkOut}&guests=${Math.min(Number(guests), r.maxGuests)}`;
              return (
                <li key={r.id} className={`card pad ${s.room}`}>
                  <div className="stack">
                    <h3>{r.name}</h3>
                    <span className="muted small">{r.description} · {d.upTo(r.maxGuests)}</span>
                    {nights > 0 && (bookable
                      ? <span className={`badge ${(r.available ?? 0) <= 3 ? 'warn' : 'ok'}`}>{d.left(r.available ?? 0)}</span>
                      : <span className="badge bad">{d.soldOut}</span>)}
                  </div>
                  <div className={s.roomPrice}>
                    {bookable ? (
                      <>
                        <span className="price">{price(r.totalPrice!)}</span>
                        <span className="muted small">{d.totalFor(nights)}</span>
                        <Link className="btn" href={href}>{d.book}</Link>
                      </>
                    ) : (
                      <span className="price">{d.from} {price(r.basePrice)} <small>{d.perNight}</small></span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <Reviews locale={locale} block={property.reviews} />
        </article>
      </div>
    </div>
  );
}
