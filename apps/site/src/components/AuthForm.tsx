'use client';

import { FormEvent, useState } from 'react';
import { Locale, t } from '@/lib/i18n';
import { ApiError, useSession } from '@/lib/session';

/** Sign in or create a traveller account, then call onDone. */
export function AuthForm({ locale, onDone }: { locale: Locale; onDone?: () => void }) {
  const d = t(locale).auth;
  const { login, register } = useSession();
  const [mode, setMode] = useState<'signIn' | 'register'>('signIn');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (mode === 'signIn') await login(String(f.get('email')), String(f.get('password')));
      else await register(String(f.get('fullName')), String(f.get('email')), String(f.get('password')));
      onDone?.();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setError(status === 429 ? d.tooMany : status === 409 ? d.exists : mode === 'register' && status === 400 ? d.passwordHint : d.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card pad stack" onSubmit={submit} style={{ maxWidth: 440 }} aria-label={mode === 'signIn' ? d.signIn : d.register}>
      <h2>{mode === 'signIn' ? d.signIn : d.register}</h2>
      {mode === 'register' && (
        <label>{d.fullName}<input name="fullName" autoComplete="name" required minLength={2} maxLength={120} /></label>
      )}
      <label>{d.email}<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>
        {d.password}
        <input name="password" type="password" autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} required minLength={mode === 'register' ? 12 : 1} maxLength={128} />
        {mode === 'register' && <span className="field-hint">{d.passwordHint}</span>}
      </label>
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="btn" type="submit" disabled={busy}>{mode === 'signIn' ? d.signIn : d.register}</button>
      <p className="small">
        {mode === 'signIn' ? d.noAccount : d.haveAccount}{' '}
        <button type="button" className="btn link" onClick={() => { setMode(mode === 'signIn' ? 'register' : 'signIn'); setError(''); }}>
          {mode === 'signIn' ? d.register : d.signIn}
        </button>
      </p>
    </form>
  );
}
