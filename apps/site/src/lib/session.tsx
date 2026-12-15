'use client';

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export interface User {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
}

const CSRF = { 'X-SafarHub-CSRF': '1' };

/**
 * The access token lives only in memory (never in localStorage, out of reach of
 * an injected script that would read storage); the refresh token is an HttpOnly
 * cookie the page cannot read at all. Reloading the page restores the session
 * through /auth/refresh.
 */
let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

async function refresh(): Promise<boolean> {
  // One refresh at a time: refresh tokens are single-use (reuse is treated as theft).
  refreshing ??= fetch('/auth/refresh', { method: 'POST', headers: CSRF, credentials: 'same-origin' })
    .then(async (res) => {
      if (!res.ok) return false;
      accessToken = (await res.json()).accessToken;
      return true;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly body: Record<string, unknown> | null) {
    super(typeof body?.detail === 'string' ? body.detail : typeof body?.message === 'string' ? body.message : `HTTP ${status}`);
  }
}

async function authorized(path: string, init: RequestInit = {}): Promise<Response> {
  const send = () =>
    fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}), ...init.headers },
    });
  let res = await send();
  if (res.status === 401 && (await refresh())) res = await send();
  return res;
}

/** Downloads a file the API only gives to the signed-in user (invoice, data export). */
export async function download(path: string, filename: string): Promise<void> {
  const res = await authorized(path, { headers: { Accept: '*/*' } });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Calls the API with the access token, renewing it once if it expired. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authorized(path, init);
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

interface SessionValue {
  user: User | null;
  ready: boolean;
  login(email: string, password: string): Promise<void>;
  register(fullName: string, email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  /** GDPR erasure (asks for the password again), then signs out. */
  deleteAccount(password: string): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void (async () => {
      if (await refresh()) {
        try {
          setUser(await api<User>('/auth/me'));
        } catch {
          setUser(null);
        }
      }
      setReady(true);
    })();
  }, []);

  const signIn = useCallback(async (path: string, body: object) => {
    const res = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data);
    accessToken = data.accessToken;
    setUser(data.user);
  }, []);

  const value = useMemo<SessionValue>(() => ({
    user,
    ready,
    login: (email, password) => signIn('/auth/login', { email, password }),
    register: (fullName, email, password) => signIn('/auth/register', { fullName, email, password }),
    async deleteAccount(password: string) {
      await api('/auth/me', { method: 'DELETE', body: JSON.stringify({ password }) });
      accessToken = null;
      setUser(null);
    },
    async logout() {
      await fetch('/auth/logout', { method: 'POST', headers: CSRF, credentials: 'same-origin' }).catch(() => undefined);
      accessToken = null;
      setUser(null);
    },
  }), [user, ready, signIn]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
