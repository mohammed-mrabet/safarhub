'use client';

import { FormEvent, useState } from 'react';
import { Locale, t } from '@/lib/i18n';
import { x } from '@/lib/i18n-extra';
import { api, ApiError, useSession } from '@/lib/session';

/** GDPR: right of access (one JSON file with everything) and right to erasure. */
export function MyData({ locale }: { locale: Locale }) {
  const d = t(locale);
  const g = x(locale).data;
  const { user, deleteAccount } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  if (done) return <p className="success" role="status">{g.deleted}</p>;
  if (!user) return null;

  async function exportData() {
    setError('');
    try {
      const [account, records] = await Promise.all([api('/auth/me'), api('/api/account/export')]);
      const blob = new Blob([JSON.stringify({ account, ...(records as object) }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: 'safarhub-mes-donnees.json' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError(d.error);
    }
  }

  async function erase(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    try {
      await deleteAccount(String(new FormData(e.currentTarget).get('password')));
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError(g.wrongPassword);
      else if (err instanceof ApiError && err.status === 409) {
        const refs = Array.isArray(err.body?.bookings) ? ` (${(err.body!.bookings as string[]).join(', ')})` : '';
        setError(`${err.message}${refs}`);
      } else setError(err instanceof ApiError ? err.message : d.error);
    }
  }

  // Partner and staff accounts are closed by an administrator.
  const traveller = user.roles.includes('CUSTOMER') && user.roles.length === 1;

  return (
    <section className="card pad stack" aria-labelledby="my-data">
      <h2 id="my-data" style={{ margin: 0 }}>{g.title}</h2>
      <p className="muted" style={{ margin: 0 }}>{g.text}</p>
      <div className="row">
        <button type="button" className="btn secondary" onClick={() => void exportData()}>{g.export}</button>
        {traveller && !confirming && <button type="button" className="btn secondary" onClick={() => setConfirming(true)}>{g.delete}</button>}
      </div>
      {confirming && (
        <form className="stack" onSubmit={erase}>
          <p className="alert" style={{ fontWeight: 400 }}>{g.deleteText}</p>
          <label>{g.password}<input name="password" type="password" required autoComplete="current-password" /></label>
          <div className="row">
            <button className="btn" type="submit">{g.confirm}</button>
            <button className="btn secondary" type="button" onClick={() => setConfirming(false)}>{x(locale).review.cancel}</button>
          </div>
        </form>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
    </section>
  );
}
