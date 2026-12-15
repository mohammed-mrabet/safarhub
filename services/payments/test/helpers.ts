import { INestApplication } from '@nestjs/common';
import { generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp } from '../src/bootstrap';
import { TokenVerifier, TravellerClaims } from '../src/common/auth';
import { loadConfig } from '../src/config';

export const SERVICE_SECRET = 'payments-secret-for-tests-0123456789abcdef';
export const BOOKING_ID = '01a27000-0000-7000-8000-000000000001';

export interface FakeBooking {
  id: string;
  reference: string;
  status: string;
  customerId: string;
  total: number;
  currency: string;
  holdExpiresAt: string;
  title: string;
  locale: 'fr' | 'en' | 'ar';
}

/** Plays the gateway (token endpoint) and the booking API (internal endpoint). */
export async function startUpstream() {
  const bookings = new Map<string, FakeBooking>();
  const seen: { url: string; authorization?: string }[] = [];
  let tokensIssued = 0;
  const server: Server = createServer((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      seen.push({ url: req.url!, authorization: req.headers.authorization });
      if (req.method === 'POST' && req.url === '/auth/token') {
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        if (body.clientId !== 'payments' || body.clientSecret !== SERVICE_SECRET) {
          res.writeHead(401).end();
          return;
        }
        tokensIssued++;
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ accessToken: `svc-token-${tokensIssued}`, expiresIn: 300 }));
        return;
      }
      const m = /^\/api\/internal\/bookings\/([^/]+)$/.exec(req.url ?? '');
      if (m && req.headers.authorization?.startsWith('Bearer svc-token-')) {
        const booking = bookings.get(decodeURIComponent(m[1]));
        res.writeHead(booking ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(booking ?? { status: 404 }));
        return;
      }
      res.writeHead(401).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, server, bookings, seen, tokens: () => tokensIssued };
}

export function heldBooking(override: Partial<FakeBooking> = {}): FakeBooking {
  return {
    id: BOOKING_ID,
    reference: 'SH-ABCDEFGH',
    status: 'held',
    customerId: 'alice',
    total: 170000,
    currency: 'MAD',
    holdExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    title: 'Riad Test — Double Room',
    locale: 'en',
    ...override,
  };
}

/** Signs tokens like the gateway; the app verifies them with the matching public key. */
export async function makeTokens() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const sign = (sub: string, roles: string[]) =>
    new SignJWT({ email: `${sub}@example.com`, roles })
      .setProtectedHeader({ alg: 'RS256' }).setSubject(sub).setIssuer('safarhub-gateway').setAudience('safarhub')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const verifier: TokenVerifier = {
    async verify(token: string) {
      const { payload } = await jwtVerify(token, publicKey, { issuer: 'safarhub-gateway', audience: 'safarhub' });
      return payload as TravellerClaims;
    },
  };
  return { sign, verifier };
}

export async function makeApp(upstreamUrl: string, verifier: TokenVerifier, env: Record<string, string> = {}): Promise<INestApplication> {
  const config = loadConfig({
    NODE_ENV: 'test',
    GATEWAY_URL: upstreamUrl,
    BOOKING_API_URL: upstreamUrl,
    PAYMENTS_CLIENT_SECRET: SERVICE_SECRET,
    ...env,
  });
  const app = await createApp(config, { verifier });
  await app.init();
  return app;
}

export const VISA_OK = { number: '4242 4242 4242 4242', expMonth: 12, expYear: new Date().getFullYear() + 2, cvc: '123' };
