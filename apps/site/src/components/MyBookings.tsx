'use client';

import { useCallback, useEffect, useState } from 'react';
import { colon, Locale, t } from '@/lib/i18n';
import { x } from '@/lib/i18n-extra';
import { Currency, priceLabel, Rates } from '@/lib/money';
import { api, ApiError, download, useSession } from '@/lib/session';
import { AuthForm } from './AuthForm';

interface Booking {
  id: string;
  reference: string;
  kind: string;
  status: string;
  title: string;
  city: string | null;
  checkIn: string | null;
  checkOut: string | null;
  startsAt: string;
  total: number;
  refundAmount: number | null;
  paidAt: string | null;
  canReview: boolean;
  review: { rating: number; comment: string } | null;
}

const BADGE: Record<string, string> = { confirmed: 'ok', checked_in: 'ok', completed: '', held: 'warn', cancelled: 'bad', expired: 'bad', no_show: 'bad' };

export function MyBookings({ locale, currency, rates }: { locale: Locale; currency: Currency; rates: Rates }) {
  const d = t(locale);
  const more = x(locale);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [thanks, setThanks] = useState('');
  const { user, ready } = useSession();
  const [items, setItems] = useState<Booking[] | null>(null);
  const [error, setError] = useState('');
  const money = (c: number) => priceLabel(c, currency, locale, rates);
  const fmt = new Intl.DateTimeFormat({ fr: 'fr-MA', en: 'en-GB', ar: 'ar-MA' }[locale], { dateStyle: 'medium', timeZone: 'Africa/Casablanca' });

  const load = useCallback(async () => {
    try {
      setItems((await api<{ items: Booking[] }>(`/api/bookings?locale=${locale}`)).items);
    } catch {
      setError(d.error);
    }
  }, [locale, d.error]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  async function cancel(b: Booking) {
    setError('');
    try {
      const quote = await api<{ refundIfCancelledNow: number }>(`/api/bookings/${b.id}`);
      if (!window.confirm(d.account.cancelConfirm(money(quote.refundIfCancelledNow)))) return;
      await api(`/api/bookings/${b.id}/cancel`, { method: 'POST', body: '{}' });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : d.error);
    }
  }

  async function invoice(b: Booking) {
    setError('');
    try {
      await download(`/api/bookings/${b.id}/invoice`, `facture-${b.reference}.pdf`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : d.error);
    }
  }

  async function review(b: Booking, form: HTMLFormElement) {
    const f = new FormData(form);
    setError('');
    try {
      await api(`/api/bookings/${b.id}/review`, { method: 'POST', body: JSON.stringify({ rating: Number(f.get('rating')), comment: String(f.get('comment')), locale }) });
      setReviewing(null);
      setThanks(more.review.thanks);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : d.error);
    }
  }

  if (!ready) return null;
  if (!user) return <AuthForm locale={locale} />;

  return (
    <div className="stack">
      {error && <p className="alert" role="alert">{error}</p>}
      {thanks && <p className="success" role="status">{thanks}</p>}
      {items?.length === 0 && <p className="muted">{d.account.empty}</p>}
      <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {(items ?? []).map((b) => (
          <li key={b.id} className="card pad row" style={{ alignItems: 'flex-start' }} data-reference={b.reference}>
            <div className="stack" style={{ gap: 4 }}>
              <span className={`badge ${BADGE[b.status] ?? ''}`}>{d.status[b.status] ?? b.status}</span>
              <strong>{b.title}</strong>
              <span className="muted small">
                {b.reference} · {b.city} · {b.checkIn && b.checkOut ? `${fmt.format(new Date(`${b.checkIn}T12:00:00Z`))} → ${fmt.format(new Date(`${b.checkOut}T12:00:00Z`))}` : fmt.format(new Date(b.startsAt))}
              </span>
              {b.refundAmount ? <span className="small">{d.account.refunded(money(b.refundAmount))}</span> : null}
              {b.review && (
                <span className="small"><strong>{more.review.yours}{colon(locale)}</strong> {'★'.repeat(b.review.rating)} — {b.review.comment}</span>
              )}
            </div>
            <span className="spacer" />
            <div className="stack" style={{ alignItems: 'flex-end' }}>
              <span className="price">{money(b.total)}</span>
              {['held', 'confirmed'].includes(b.status) && new Date(b.startsAt) > new Date() && (
                <button type="button" className="btn secondary" onClick={() => void cancel(b)}>{d.account.cancel}</button>
              )}
              {b.paidAt && (
                <button type="button" className="btn link" onClick={() => void invoice(b)}>{more.invoice}</button>
              )}
              {b.canReview && reviewing !== b.id && (
                <button type="button" className="btn secondary" onClick={() => setReviewing(b.id)}>{more.review.write}</button>
              )}
            </div>
            {reviewing === b.id && (
              <form
                className="stack"
                style={{ flexBasis: '100%' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void review(b, e.currentTarget);
                }}
              >
                <fieldset className="row" style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend className="small" style={{ fontWeight: 600 }}>{more.review.rating}</legend>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <label key={n} className="row" style={{ gap: 4, fontWeight: 400 }}>
                      <input type="radio" name="rating" value={n} defaultChecked={n === 5} required /> {n} ★
                    </label>
                  ))}
                </fieldset>
                <label>{more.review.comment}<textarea name="comment" required minLength={10} maxLength={2000} rows={4} /></label>
                <span className="field-hint">{more.review.hint}</span>
                <div className="row">
                  <button className="btn" type="submit">{more.review.submit}</button>
                  <button className="btn secondary" type="button" onClick={() => setReviewing(null)}>{more.review.cancel}</button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
