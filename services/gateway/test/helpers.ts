import * as zlib from 'node:zlib';
import { INestApplication } from '@nestjs/common';
import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { GatewayConfig, loadConfig } from '../src/config';
import { UsersService } from '../src/users/users.service';

export const ADMIN = { email: 'admin@safarhub.test', password: 'Admin-Passw0rd-2027' };
export const PAYMENTS_SECRET = 'payments-secret-for-tests-0123456789abcdef';
export const REVIEWS_SECRET = 'reviews-secret-for-tests-0123456789abcdef';
export const PARTNER = { email: 'partner@safarhub.test', password: 'Partner-Pass-2027!' };

export interface RecordedRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

/** A fake core API that records what the gateway forwards to it. */
export async function startUpstream(): Promise<{ url: string; server: Server; received: RecordedRequest[]; replies: Map<string, { status: number; body: unknown }> }> {
  const received: RecordedRequest[] = [];
  /** Canned answers by "METHOD /path". */
  const replies = new Map<string, { status: number; body: unknown }>();
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      received.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
      res.setHeader('content-type', 'application/json');
      const canned = replies.get(`${req.method} ${req.url}`);
      if (canned) {
        res.statusCode = canned.status;
        res.end(JSON.stringify(canned.body));
        return;
      }
      res.setHeader('x-total-count', '1');
      res.setHeader('set-cookie', 'upstream=leak');
      res.setHeader('server', 'secret-upstream/1.0');
      res.statusCode = req.url?.includes('/missing') ? 404 : 200;
      const payload = Buffer.from(JSON.stringify({ ok: true, path: req.url }));
      // Compress like FrankenPHP/Caddy does (zstd first, then gzip) when the caller allows it.
      const accepted = String(req.headers['accept-encoding'] ?? '');
      if (accepted.includes('zstd')) {
        res.setHeader('content-encoding', 'zstd');
        res.end(zlib.zstdCompressSync(payload));
      } else if (accepted.includes('gzip')) {
        res.setHeader('content-encoding', 'gzip');
        res.end(zlib.gzipSync(payload));
      } else {
        res.end(payload);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, server, received, replies };
}

export async function makeApp(overrides: Partial<NodeJS.ProcessEnv> = {}): Promise<{
  app: INestApplication;
  config: GatewayConfig;
}> {
  const config = loadConfig({
    NODE_ENV: 'test',
    SEED_ADMIN_EMAIL: ADMIN.email,
    SEED_ADMIN_PASSWORD: ADMIN.password,
    LOCKOUT_MAX_FAILURES: '3',
    BOOKING_API_URL: 'http://127.0.0.1:9',
    MAX_BODY_BYTES: String(64 * 1024),
    PAYMENTS_CLIENT_SECRET: PAYMENTS_SECRET,
    REVIEWS_CLIENT_SECRET: REVIEWS_SECRET,
    ...overrides,
  });
  const app = await createApp(config);
  await app.init();
  await app.get(UsersService).create({
    email: PARTNER.email,
    fullName: 'Nadia Partner',
    password: PARTNER.password,
    roles: ['PARTNER'],
    orgId: 'org-test',
  });
  return { app, config };
}

export async function login(app: INestApplication, creds: { email: string; password: string }) {
  const res = await request(app.getHttpServer()).post('/auth/login').send(creds).expect(200);
  const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('sh_refresh='));
  return { accessToken: res.body.accessToken as string, cookie: cookie!.split(';')[0], body: res.body };
}
