import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from '../src/api/client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const user = { id: 'u1', email: 'r@x.fr', fullName: 'Rita', roles: ['RECRUITER'] };

describe('ApiClient', () => {
  it('keeps the access token in memory and sends it as a bearer token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(200, { accessToken: 'A1', user }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const client = new ApiClient('', fetchMock);
    await client.login('r@x.fr', 'secret');
    await client.get('/api/jobs');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer A1');
    expect(localStorage.length).toBe(0);
  });

  it('refreshes once on 401 and replays the request', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(200, { accessToken: 'OLD', user }))
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(json(200, { accessToken: 'NEW', user }))
      .mockResolvedValueOnce(json(200, { items: [] }));
    const client = new ApiClient('', fetchMock);
    await client.login('r@x.fr', 'secret');
    expect(await client.get('/api/jobs')).toEqual({ items: [] });
    const refreshCall = fetchMock.mock.calls[2];
    expect(refreshCall[0]).toBe('/auth/refresh');
    expect(refreshCall[1].headers['X-SafarHub-CSRF']).toBe('1');
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe('Bearer NEW');
  });

  it('shares a single refresh between concurrent 401s (refresh tokens are single-use)', async () => {
    let refreshes = 0;
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url === '/auth/refresh') {
        refreshes++;
        await new Promise((r) => setTimeout(r, 10));
        return json(200, { accessToken: 'NEW', user });
      }
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === 'Bearer NEW' ? json(200, { ok: url }) : json(401, {});
    });
    const client = new ApiClient('', fetchMock as unknown as typeof fetch);
    await Promise.all([client.get('/api/a'), client.get('/api/b'), client.get('/api/c')]);
    expect(refreshes).toBe(1);
  });

  it('gives up after a failed refresh and clears the session', async () => {
    const onChange = vi.fn();
    const fetchMock = vi.fn().mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(401, {}));
    const client = new ApiClient('', fetchMock);
    client.onSessionChange = onChange;
    await expect(client.get('/api/jobs')).rejects.toBeInstanceOf(ApiError);
    expect(onChange).toHaveBeenCalledWith(null);
    expect(client.token).toBeNull();
  });

  it('exposes problem details (message and field errors)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(422, { detail: 'Invalid', errors: { title: ['Too short'] } }));
    const client = new ApiClient('', fetchMock);
    const err = await client.post('/api/jobs', {}).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(422);
    expect(err.errors.title).toEqual(['Too short']);
  });
});
