import { INestApplication } from '@nestjs/common';
import { decodeJwt } from 'jose';
import { Server } from 'node:http';
import request from 'supertest';
import { loadConfig } from '../src/config';
import { makeApp, PAYMENTS_SECRET, RecordedRequest, REVIEWS_SECRET, startUpstream } from './helpers';

describe('Service accounts (OAuth2 client credentials)', () => {
  let app: INestApplication;
  let upstream: { url: string; server: Server; received: RecordedRequest[] };

  beforeEach(async () => {
    upstream = await startUpstream();
    ({ app } = await makeApp({ BOOKING_API_URL: upstream.url }));
  });
  afterEach(async () => {
    await app.close();
    await new Promise((r) => upstream.server.close(r));
  });

  const http = () => request(app.getHttpServer());
  const token = (clientId: string, clientSecret: string) => http().post('/auth/token').send({ clientId, clientSecret });

  it('issues a short-lived token with a service-only role', async () => {
    const res = await token('payments', PAYMENTS_SECRET).expect(200);
    expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 300 });
    const claims = decodeJwt(res.body.accessToken);
    expect(claims.sub).toBe('svc:payments');
    expect(claims.roles).toEqual(['SERVICE_PAYMENTS']);
    expect((claims.exp as number) - (claims.iat as number)).toBe(300);
  });

  it('gives each service its own role, and one service cannot use another one\'s secret', async () => {
    const reviews = decodeJwt((await token('reviews', REVIEWS_SECRET).expect(200)).body.accessToken);
    expect(reviews).toMatchObject({ sub: 'svc:reviews', roles: ['SERVICE_REVIEWS'] });
    await token('reviews', PAYMENTS_SECRET).expect(401);
    await token('payments', REVIEWS_SECRET).expect(401);
  });

  it('refuses a wrong secret, an unknown client and prototype tricks with the same answer', async () => {
    const wrong = await token('payments', 'nope').expect(401);
    const unknown = await token('billing', PAYMENTS_SECRET).expect(401);
    await token('__proto__', 'x').expect(401);
    await token('constructor', 'x').expect(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('a service token is not a user session', async () => {
    const { accessToken } = (await token('payments', PAYMENTS_SECRET)).body;
    await http().get('/auth/me').set('Authorization', `Bearer ${accessToken}`).expect(403);
    await http().get('/auth/users').set('Authorization', `Bearer ${accessToken}`).expect(403);
  });

  it('never relays internal service endpoints from the outside', async () => {
    const { accessToken } = (await token('payments', PAYMENTS_SECRET)).body;
    await http().get('/api/internal/applications/1/cv').set('Authorization', `Bearer ${accessToken}`).expect(404);
    await http().put('/api/internal/applications/1/match').expect(404);
    expect(upstream.received).toHaveLength(0);
  });

  it('rejects weak client secrets at startup', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', PAYMENTS_CLIENT_SECRET: 'short' })).toThrow(/at least 32/);
  });
});
