import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Checkout, Item } from '@/components/Checkout';
import { catalog, cleanQuery } from '@/lib/api';
import { colon, isLocale, Locale, t } from '@/lib/i18n';
import { pricer } from '@/lib/prefs';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const INTL = { fr: 'fr-MA', en: 'en-GB', ar: 'ar-MA' } as const;
const UUID = /^[0-9a-f-]{36}$/i;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: t(isLocale(locale) ? locale : 'fr').checkout.title, robots: { index: false } };
}

export default async function CheckoutPage({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  const d = t(locale);
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');
  const q = cleanQuery(sp);
  const { currency, rates, price } = await pricer(locale);
  const dateFmt = new Intl.DateTimeFormat(INTL[locale], { dateStyle: 'full', timeZone: 'UTC' });

  let item: Item | null = null;
  let lines: string[] = [];
  if (one('type') === 'stay' && UUID.test(one('roomTypeId')) && q.checkIn && q.checkOut) {
    const property = await catalog.property(locale, one('property'), { checkIn: q.checkIn, checkOut: q.checkOut });
    const room = property?.roomTypes.find((r) => r.id === one('roomTypeId'));
    if (property && room) {
      const nights = Math.round((Date.parse(q.checkOut) - Date.parse(q.checkIn)) / 86_400_000);
      item = { kind: 'stay', title: `${property.name} — ${room.name}`, roomTypeId: room.id, checkIn: q.checkIn, checkOut: q.checkOut, nights, maxGuests: room.maxGuests, guests: Number(q.guests ?? 2), touristTaxPerAdultNight: property.touristTaxPerAdultNight, policy: property.cancellationPolicy };
      lines = [
        `${dateFmt.format(new Date(q.checkIn))} → ${dateFmt.format(new Date(q.checkOut))} (${d.nights(nights)})`,
        room.totalPrice !== null ? `${d.checkout.subtotal}${colon(locale)}${price(room.totalPrice)}` : '',
        d.touristTax(price(property.touristTaxPerAdultNight)),
      ];
    }
  } else if (one('type') === 'excursion' && UUID.test(one('departureId'))) {
    const excursion = await catalog.excursion(locale, one('excursion'));
    const dep = excursion?.departures?.find((x) => x.id === one('departureId'));
    if (excursion && dep) {
      item = { kind: 'excursion', title: excursion.title, departureId: dep.id, startsAt: dep.startsAt, seatsLeft: dep.seatsLeft, priceAdult: excursion.priceAdult, priceChild: excursion.priceChild, policy: excursion.cancellationPolicy };
      lines = [
        new Intl.DateTimeFormat(INTL[locale], { dateStyle: 'full', timeStyle: 'short', timeZone: 'Africa/Casablanca' }).format(new Date(dep.startsAt)),
        `${price(excursion.priceAdult)} ${d.perAdult} · ${price(excursion.priceChild)} / ${d.child}`,
      ];
    }
  }
  if (!item) notFound();

  return (
    <div className="container" style={{ maxWidth: 760 }}>
      <h1 style={{ marginTop: 28 }}>{d.checkout.title}</h1>
      <section className="card pad stack" aria-label={d.checkout.summary} style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: '1.2rem' }}>{item.title}</h2>
        {lines.filter(Boolean).map((l) => <span key={l} className="muted">{l}</span>)}
        <span className="small">{d.policy[item.policy]}</span>
      </section>
      <Checkout locale={locale} item={item} currency={currency} rates={rates} />
    </div>
  );
}
