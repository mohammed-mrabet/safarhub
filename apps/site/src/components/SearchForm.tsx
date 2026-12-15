'use client';

import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { Locale, t } from '@/lib/i18n';
import s from './SearchForm.module.css';

export interface SearchValues {
  city?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function SearchForm({ locale, cities, initial = {} }: { locale: Locale; cities: string[]; initial?: SearchValues }) {
  const d = t(locale);
  const router = useRouter();
  const today = iso(new Date());
  const [checkIn, setCheckIn] = useState(initial.checkIn ?? '');
  const [checkOut, setCheckOut] = useState(initial.checkOut ?? '');

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const q = new URLSearchParams();
    for (const key of ['city', 'checkIn', 'checkOut', 'guests']) {
      const v = String(form.get(key) ?? '');
      if (v) q.set(key, v);
    }
    router.push(`/${locale}/hotels?${q.toString()}`);
  }

  function arrival(value: string) {
    setCheckIn(value);
    // Keep a valid stay: departure at least one night after arrival.
    if (value && (!checkOut || checkOut <= value)) {
      const next = new Date(`${value}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 2);
      setCheckOut(iso(next));
    }
  }

  const minOut = checkIn ? iso(new Date(new Date(`${checkIn}T12:00:00Z`).getTime() + 86_400_000)) : today;

  return (
    <form className={`card ${s.form}`} onSubmit={submit} role="search">
      <label>
        {d.search.city}
        <select name="city" defaultValue={initial.city ?? ''}>
          <option value="">{d.search.anyCity}</option>
          {cities.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label>
        {d.search.checkIn}
        <input type="date" name="checkIn" min={today} value={checkIn} onChange={(e) => arrival(e.target.value)} />
      </label>
      <label>
        {d.search.checkOut}
        <input type="date" name="checkOut" min={minOut} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} required={Boolean(checkIn)} />
      </label>
      <label>
        {d.search.guests}
        <select name="guests" defaultValue={initial.guests ?? '2'}>
          {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <button className="btn" type="submit">{d.search.submit}</button>
    </form>
  );
}
