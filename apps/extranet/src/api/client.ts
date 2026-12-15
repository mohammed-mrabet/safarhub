import type { User } from './types';

/** RFC 9457 problem details returned by every SafarHub service. */
export class ApiError extends Error {
  readonly status: number;
  readonly errors: Record<string, string[]>;

  constructor(status: number, message: string, errors: Record<string, string[]> = {}) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

export interface Session {
  accessToken: string;
  user: User;
}

type Fetch = typeof fetch;

/**
 * Talks to the gateway.
 *
 * Security choices:
 *  - the access token lives in memory only (never localStorage: an XSS could read it);
 *  - the refresh token is an HttpOnly cookie the JavaScript cannot see;
 *  - refresh/logout send a custom header that a cross-site form cannot forge (CSRF);
 *  - concurrent 401s share ONE refresh call (refresh tokens are single-use).
 */
export class ApiClient {
  private session: Session | null = null;
  private refreshing: Promise<Session | null> | null = null;
  onSessionChange: (s: Session | null) => void = () => {};

  private readonly baseUrl: string;
  private readonly fetchImpl: Fetch;

  constructor(baseUrl = '', fetchImpl: Fetch = (...args) => fetch(...args)) {
    this.baseUrl = baseUrl;
    this.fetchImpl = fetchImpl;
  }

  get token(): string | null {
    return this.session?.accessToken ?? null;
  }

  async login(email: string, password: string): Promise<User> {
    const res = await this.fetchImpl(`${this.baseUrl}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw await ApiClient.toError(res);
    const body = (await res.json()) as Session;
    this.setSession({ accessToken: body.accessToken, user: body.user });
    return body.user;
  }

  /** Restores a session after a page reload, using the refresh cookie. */
  async restore(): Promise<User | null> {
    return (await this.refresh())?.user ?? null;
  }

  async logout(): Promise<void> {
    await this.fetchImpl(`${this.baseUrl}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-SafarHub-CSRF': '1' },
    }).catch(() => undefined);
    this.setSession(null);
  }

  refresh(): Promise<Session | null> {
    this.refreshing ??= (async () => {
      try {
        const res = await this.fetchImpl(`${this.baseUrl}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-SafarHub-CSRF': '1' },
        });
        if (!res.ok) {
          this.setSession(null);
          return null;
        }
        const body = (await res.json()) as Session;
        this.setSession({ accessToken: body.accessToken, user: body.user });
        return this.session;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.send(method, path, body);
    if (res.status === 204) return undefined as T;
    if (!res.ok) throw await ApiClient.toError(res);
    return (await res.json()) as T;
  }

  /** Raw response body (file downloads). */
  async blob(path: string): Promise<Blob> {
    const res = await this.send('GET', path);
    if (!res.ok) throw await ApiClient.toError(res);
    return res.blob();
  }

  get<T>(path: string) {
    return this.request<T>('GET', path);
  }
  post<T>(path: string, body?: unknown) {
    return this.request<T>('POST', path, body);
  }
  put<T>(path: string, body?: unknown) {
    return this.request<T>('PUT', path, body);
  }
  patch<T>(path: string, body?: unknown) {
    return this.request<T>('PATCH', path, body);
  }

  private async send(method: string, path: string, body?: unknown, retried = false): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.session) headers.Authorization = `Bearer ${this.session.accessToken}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // Expired access token: refresh once, replay once.
    if (res.status === 401 && !retried && (await this.refresh())) {
      return this.send(method, path, body, true);
    }
    return res;
  }

  private setSession(s: Session | null) {
    this.session = s;
    this.onSessionChange(s);
  }

  private static async toError(res: Response): Promise<ApiError> {
    try {
      const p = (await res.json()) as { detail?: string; message?: string | string[]; errors?: Record<string, string[]> };
      const message = p.detail ?? (Array.isArray(p.message) ? p.message.join(', ') : p.message) ?? res.statusText;
      return new ApiError(res.status, message, p.errors ?? {});
    } catch {
      return new ApiError(res.status, res.statusText || 'Erreur réseau');
    }
  }
}

export const api = new ApiClient(import.meta.env.VITE_GATEWAY_URL ?? '');
