'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { colon, Locale, t } from '@/lib/i18n';
import { Currency, priceLabel, Rates } from '@/lib/money';
import { api, ApiError, useSession } from '@/lib/session';
import { AuthForm } from './AuthForm';

export type Item =
  | { kind: 'stay'; title: string; roomTypeId: string; checkIn: string; checkOut: string; nights: number; maxGuests: number; guests: number; touristTaxPerAdultNight: number; policy: string }
  | { kind: 'excursion'; title: string; departureId: string; startsAt: string; seatsLeft: number; priceAdult: number; priceChild: number; policy: string };

interface Booking {
  id: string;
  reference: string;
  status: string;
  subtotal: number;
  touristTax: number;
  total: number;
  holdExpiresAt: string | null;
}

type Step = 'details' | 'pay' | 'confirming' | 'confirmed' | 'expired';

export function Checkout({ locale, item, currency, rates }: { locale: Locale; item: Item; currency: Currency; rates: Rates }) {
  const d = t(locale);
  const c = d.checkout;
  const { user, ready } = useSession();
  const [step, setStep] = useState<Step>('details');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  // One key per payment attempt: a network retry of the same attempt can never charge twice.
  const attemptKey = useRef<string | null>(null);
  const money = (centimes: number) => priceLabel(centimes, currency, locale, rates);
  const mad = (centimes: number) => priceLabel(centimes, 'MAD', locale, rates);

  useEffect(() => {
    if (step !== 'pay' || !booking?.holdExpiresAt) return;
    const until = Date.parse(booking.holdExpiresAt);
    const tick = () => {
      const left = Math.max(0, Math.round((until - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) setStep('expired');
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [step, booking]);

  if (!ready) return null;
  if (!user) {
    return (
      <div className="stack">
        <p className="notice">{c.signInFirst}</p>
        <AuthForm locale={locale} />
      </div>
    );
  }

  async function hold(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const common = {
      adults: Number(f.get('adults')),
      children: Number(f.get('children') ?? 0),
      guestName: String(f.get('guestName')),
      guestEmail: String(f.get('guestEmail')),
      guestPhone: String(f.get('guestPhone') ?? ''),
      specialRequests: String(f.get('specialRequests') ?? ''),
      locale,
    };
    setBusy(true);
    setError('');
    try {
      const created = item.kind === 'stay'
        ? await api<Booking>('/api/bookings/stays', { method: 'POST', body: JSON.stringify({ ...common, roomTypeId: item.roomTypeId, checkIn: item.checkIn, checkOut: item.checkOut, units: Number(f.get('units') ?? 1) }) })
        : await api<Booking>('/api/bookings/excursions', { method: 'POST', body: JSON.stringify({ ...common, departureId: item.departureId }) });
      setBooking(created);
      setStep('pay');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : d.error);
    } finally {
      setBusy(false);
    }
  }

  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!booking) return;
    const f = new FormData(e.currentTarget);
    const [mm, yy] = String(f.get('expiry')).split('/').map((s) => Number(s.trim()));
    attemptKey.current ??= crypto.randomUUID();
    setBusy(true);
    setError('');
    try {
      await api('/api/payments', {
        method: 'POST',
        headers: { 'Idempotency-Key': attemptKey.current },
        body: JSON.stringify({ bookingId: booking.id, card: { number: String(f.get('card')), expMonth: mm, expYear: yy < 100 ? 2000 + yy : yy, cvc: String(f.get('cvc')) } }),
      });
      setStep('confirming');
      // The booking is confirmed by the booking service when it receives the payment event.
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 750));
        const current = await api<Booking>(`/api/bookings/${booking.id}?locale=${locale}`);
        if (current.status === 'confirmed') {
          setBooking(current);
          setStep('confirmed');
          return;
        }
      }
    } catch (err) {
      attemptKey.current = null; // a declined card: the next attempt is a new payment
      const code = err instanceof ApiError ? (err.body?.failureCode as string | undefined) : undefined;
      setError(code ? c.declined[code] ?? d.error : err instanceof ApiError ? err.message : d.error);
    } finally {
      setBusy(false);
    }
  }

  if (step === 'confirmed' && booking) {
    return (
      <div className="success stack" role="status">
        <h2>{c.confirmed}</h2>
        <p>{c.confirmedText(booking.reference)}</p>
        <a className="btn" href={`/${locale}/account`}>{d.nav.account}</a>
      </div>
    );
  }
  if (step === 'expired') return <p className="alert" role="alert">{c.expired}</p>;

  return (
    <div className="stack">
      {step === 'details' && (
        <form className="card pad stack" onSubmit={hold}>
          <div className="row">
            {item.kind === 'stay' && (
              <label>{c.rooms}<input name="units" type="number" min={1} max={5} defaultValue={1} /></label>
            )}
            <label>{c.adults}<input name="adults" type="number" min={1} max={item.kind === 'stay' ? 20 : Math.min(20, item.seatsLeft)} defaultValue={item.kind === 'stay' ? Math.max(1, item.guests) : 2} /></label>
            <label>{c.children}<input name="children" type="number" min={0} max={10} defaultValue={0} /></label>
          </div>
          <label>{c.guestName}<input name="guestName" required minLength={2} maxLength={120} defaultValue={user.fullName} autoComplete="name" /></label>
          <label>{c.email}<input name="guestEmail" type="email" required maxLength={254} defaultValue={user.email} autoComplete="email" /></label>
          <label>{c.phone}<input name="guestPhone" type="tel" maxLength={30} autoComplete="tel" /></label>
          <label>{c.requests}<textarea name="specialRequests" maxLength={500} /></label>
          {error && <p className="alert" role="alert">{error}</p>}
          <button className="btn" type="submit" disabled={busy}>{c.hold}</button>
        </form>
      )}

      {(step === 'pay' || step === 'confirming') && booking && (
        <form className="card pad stack" onSubmit={pay}>
          <p className="notice">{c.held(booking.reference)}</p>
          <p aria-live="polite"><strong>{c.remaining}{colon(locale)}{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</strong></p>
          <dl className="stack" style={{ gap: 4, margin: 0 }}>
            <div className="row"><dt>{c.subtotal}</dt><span className="spacer" /><dd>{money(booking.subtotal)}</dd></div>
            {booking.touristTax > 0 && <div className="row"><dt>{c.tax}</dt><span className="spacer" /><dd>{money(booking.touristTax)}</dd></div>}
            <div className="row"><dt><strong>{c.total}</strong></dt><span className="spacer" /><dd><strong>{mad(booking.total)}</strong>{currency !== 'MAD' && <> ({money(booking.total)})</>}</dd></div>
          </dl>
          <p className="small muted">{c.chargedIn}</p>
          <p className="small notice">{c.testCards}</p>
          <label>{c.card}<input name="card" inputMode="numeric" autoComplete="cc-number" required pattern="[0-9 ]{12,23}" placeholder="4242 4242 4242 4242" /></label>
          <div className="row">
            <label>{c.expiry}<input name="expiry" required pattern="(0[1-9]|1[0-2]) ?/ ?[0-9]{2}" placeholder="12/29" autoComplete="cc-exp" /></label>
            <label>{c.cvc}<input name="cvc" required pattern="[0-9]{3,4}" inputMode="numeric" autoComplete="cc-csc" placeholder="123" /></label>
          </div>
          {error && <p className="alert" role="alert">{error}</p>}
          {step === 'confirming'
            ? <p className="notice" role="status">{c.confirming}</p>
            : <button className="btn" type="submit" disabled={busy}>{c.pay(mad(booking.total))}</button>}
        </form>
      )}
    </div>
  );
}
