import { INestApplication } from '@nestjs/common';
import { Server } from 'node:http';
import request from 'supertest';
import { login, makeApp, PARTNER, RecordedRequest, startUpstream } from './helpers';

describe('Gateway routing and hardening (e2e)', () => {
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

  it('requires a token for private API routes', async () => {
    await http().get('/api/jobs').expect(401);
    expect(upstream.received).toHaveLength(0);
  });

  it('forwards authenticated calls with the token and a request id, never the cookies', async () => {
    const { accessToken } = await login(app, PARTNER);
    const res = await http()
      .get('/api/jobs?status=open')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', 'sh_refresh=secret')
      .set('X-Internal-Role', 'ADMIN')
      .set('X-Request-Id', 'client-req-12345')
      .expect(200);

    expect(res.body).toEqual({ ok: true, path: '/api/jobs?status=open' });
    const fwd = upstream.received[0];
    expect(fwd.headers.authorization).toBe(`Bearer ${accessToken}`);
    expect(fwd.headers['x-request-id']).toBe('client-req-12345');
    expect(fwd.headers.cookie).toBeUndefined();
    expect(fwd.headers['x-internal-role']).toBeUndefined();
    expect(res.headers['x-request-id']).toBe('client-req-12345');
  });

  it('returns plain JSON even when the browser accepts zstd (Chrome) and the core API compresses', async () => {
    const res = await http()
      .get('/api/public/jobs')
      .set('Accept-Encoding', 'gzip, deflate, br, zstd')
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(JSON.parse((res.body as Buffer).toString('utf8'))).toEqual({ ok: true, path: '/api/public/jobs' });
    // The browser's encodings are not passed on: the gateway negotiates its own with the core API.
    expect(upstream.received.at(-1)!.headers['accept-encoding']).not.toContain('zstd');
  });

  it('routes /api/payments to the payments service, with a token', async () => {
    const payments = await startUpstream();
    const routed = await makeApp({ BOOKING_API_URL: upstream.url, PAYMENTS_API_URL: payments.url });
    try {
      const server = routed.app.getHttpServer();
      await request(server).post('/api/payments').send({ bookingId: 'x' }).expect(401);
      const { accessToken } = await login(routed.app, PARTNER);
      await request(server).post('/api/payments').set('Authorization', `Bearer ${accessToken}`).send({ bookingId: 'x' }).expect(200);
      await request(server).get('/api/payments/abc').set('Authorization', `Bearer ${accessToken}`).expect(200);
      expect(payments.received.map((r) => `${r.method} ${r.url}`)).toEqual(['POST /api/payments', 'GET /api/payments/abc']);
      expect(upstream.received.filter((r) => r.url.startsWith('/api/payments'))).toHaveLength(0);

      // Stripe calls the webhook without a token: the exact bytes and the signature reach the payments service.
      const raw = '{"id":"evt_1",  "type":"payment_intent.succeeded"}';
      await request(server).post('/api/payments/webhooks/stripe').set('Content-Type', 'application/json').set('Stripe-Signature', 't=1,v1=abc').send(raw).expect(200);
      const hook = payments.received.at(-1)!;
      expect(hook.url).toBe('/api/payments/webhooks/stripe');
      expect(hook.body.toString()).toBe(raw);
      expect(hook.headers['stripe-signature']).toBe('t=1,v1=abc');
      // Only that one path is public.
      await request(server).get('/api/payments/webhooks/stripe').expect(401);
      await request(server).post('/api/payments/webhooks/other').expect(401);
    } finally {
      await routed.app.close();
      await new Promise((r) => payments.server.close(r));
    }
  });

  it('replaces unsafe client request ids', async () => {
    const res = await http().get('/api/public/jobs').set('X-Request-Id', 'bad id; DROP TABLE').expect(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('only returns safe upstream response headers', async () => {
    const res = await http().get('/api/public/jobs').expect(200);
    expect(res.headers['x-total-count']).toBe('1');
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.headers.server).toBeUndefined();
  });

  it('serves the public job board without a token and relays upstream status codes', async () => {
    await http().get('/api/public/jobs').expect(200);
    await http().get('/api/public/missing').expect(404);
  });

  it('streams request bodies (e.g. a CV upload) to the core API', async () => {
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(10_000, 1)]);
    await http()
      .post('/api/public/jobs/42/applications')
      .field('fullName', 'Mohammed Test')
      .attach('cv', pdf, { filename: 'cv.pdf', contentType: 'application/pdf' })
      .expect(200);
    const fwd = upstream.received[0];
    expect(fwd.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(fwd.body.includes(pdf)).toBe(true);
  });

  it('rejects bodies larger than the limit before reaching the core API', async () => {
    const big = Buffer.alloc(80 * 1024, 1);
    await http().post('/api/public/jobs/1/applications').attach('cv', big, 'cv.pdf').expect(413);
    expect(upstream.received).toHaveLength(0);
  });

  it('answers 502 when the core API is down', async () => {
    await new Promise((r) => upstream.server.close(r));
    upstream.server.closeAllConnections?.();
    const res = await http().get('/api/public/jobs').expect(502);
    expect(res.body.message).toBe('Upstream service unavailable');
  });

  it('sends security headers and hides the framework', async () => {
    const res = await http().get('/health').expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('only allows CORS from configured origins', async () => {
    const ok = await http().options('/auth/login').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const evil = await http().options('/auth/login').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('publishes the public signing key (and nothing private) as JWKS', async () => {
    const res = await http().get('/.well-known/jwks.json').expect(200);
    const [key] = res.body.keys;
    expect(key).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'safarhub-1' });
    expect(key.d).toBeUndefined();
    expect(key.p).toBeUndefined();
  });
});
