'use client';

import { useCallback, useEffect, useState } from 'react';
import { Locale, t } from '@/lib/i18n';
import { Currency, priceLabel, Rates } from '@/lib/money';
import { api, ApiError, useSession } from '@/lib/session';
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
}

const BADGE: Record<string, string> = { confirmed: 'ok', checked_in: 'ok', completed: '', held: 'warn', cancelled: 'bad', expired: 'bad', no_show: 'bad' };

export function MyBookings({ locale, currency, rates }: { locale: Locale; currency: Currency; rates: Rates }) {
  const d = t(locale);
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

  if (!ready) return null;
  if (!user) return <AuthForm locale={locale} />;

  return (
    <div className="stack">
      {error && <p className="alert" role="alert">{error}</p>}
      {items?.length === 0 && <p className="muted">{d.account.empty}</p>}
      <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {(items ?? []).map((b) => (
          <li key={b.id} className="card pad row" style={{ alignItems: 'flex-start' }}>
            <div className="stack" style={{ gap: 4 }}>
              <span className={`badge ${BADGE[b.status] ?? ''}`}>{d.status[b.status] ?? b.status}</span>
              <strong>{b.title}</strong>
              <span className="muted small">
                {b.reference} · {b.city} · {b.checkIn && b.checkOut ? `${fmt.format(new Date(`${b.checkIn}T12:00:00Z`))} → ${fmt.format(new Date(`${b.checkOut}T12:00:00Z`))}` : fmt.format(new Date(b.startsAt))}
              </span>
              {b.refundAmount ? <span className="small">{d.account.refunded(money(b.refundAmount))}</span> : null}
            </div>
            <span className="spacer" />
            <div className="stack" style={{ alignItems: 'flex-end' }}>
              <span className="price">{money(b.total)}</span>
              {['held', 'confirmed'].includes(b.status) && new Date(b.startsAt) > new Date() && (
                <button type="button" className="btn secondary" onClick={() => void cancel(b)}>{d.account.cancel}</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
