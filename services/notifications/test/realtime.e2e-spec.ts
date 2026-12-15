import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { exportJWK, generateKeyPair, KeyLike, SignJWT } from 'jose';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { io, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { LiveNotification } from '../src/processor';
import { RealtimeGateway } from '../src/realtime.gateway';
import { JwksTokenVerifier } from '../src/token-verifier';

describe('Real-time notifications over WebSocket (e2e)', () => {
  let app: INestApplication;
  let jwksServer: Server;
  let privateKey: KeyLike;
  let url: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    jwksServer = createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((r) => jwksServer.listen(0, '127.0.0.1', r));
    const jwksUrl = `http://127.0.0.1:${(jwksServer.address() as AddressInfo).port}/jwks`;

    const config = loadConfig({ NODE_ENV: 'test', JWKS_URL: jwksUrl });
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot(config, {
          mailer: { send: async () => undefined },
          verifier: new JwksTokenVerifier(jwksUrl, 'safarhub-gateway', 'safarhub'),
        }),
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterEach(() => {
    sockets.splice(0).forEach((s) => s.disconnect());
  });
  afterAll(async () => {
    await app.close();
    await new Promise((r) => jwksServer.close(r));
  });

  const token = (sub: string, roles: string[], ttl = '5m', key = privateKey, org?: string) =>
    new SignJWT(org ? { roles, org } : { roles })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setSubject(sub)
      .setIssuer('safarhub-gateway')
      .setAudience('safarhub')
      .setExpirationTime(ttl)
      .sign(key);

  function connect(auth: Record<string, unknown>): Socket {
    const s = io(url, { path: '/ws', auth, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    return s;
  }
  const once = <T>(s: Socket, ev: string) => new Promise<T>((resolve) => s.once(ev, resolve));

  async function ready(sub: string, roles: string[], org?: string) {
    const s = connect({ token: await token(sub, roles, '5m', privateKey, org) });
    const { rooms } = await once<{ rooms: string[] }>(s, 'ready');
    return { s, rooms };
  }

  const sample: LiveNotification = {
    eventId: 'e', type: 'booking.confirmed', occurredAt: '2027-01-01T00:00:00Z',
    bookingId: 'b', reference: 'SH-ABCDEFGH', status: 'confirmed', title: 'Riad', message: 'Nouvelle réservation',
  };

  it('refuses connections without a token', async () => {
    const s = connect({});
    const [err] = await Promise.all([once<{ message: string }>(s, 'error'), once(s, 'disconnect')]);
    expect(err).toEqual({ message: 'Authentication required' });
  });

  it('refuses tokens signed by another key', async () => {
    const other = await generateKeyPair('RS256');
    const s = connect({ token: await token('u1', ['PARTNER'], '5m', other.privateKey) });
    expect(await once<{ message: string }>(s, 'error')).toEqual({ message: 'Invalid or expired token' });
  });

  it('assigns rooms from the verified claims only', async () => {
    expect((await ready('p1', ['PARTNER', 'SUPERUSER'], 'org-riads')).rooms).toEqual(['user:p1', 'org:org-riads']);
    expect((await ready('a1', ['ADMIN'])).rooms).toEqual(['user:a1', 'role:ADMIN']);
    expect((await ready('c1', ['CUSTOMER'], 'org-riads')).rooms).toEqual(['user:c1']);
    expect((await ready('p2', ['PARTNER'], 'org:evil')).rooms).toEqual(['user:p2']);
  });

  it('delivers to the targeted rooms and nobody else', async () => {
    const riad = await ready('p1', ['PARTNER'], 'org-riads');
    const otherHotel = await ready('p2', ['PARTNER'], 'org-hotels');
    const traveller = await ready('c1', ['CUSTOMER']);
    const otherTraveller = await ready('c2', ['CUSTOMER']);
    const got: string[] = [];
    riad.s.on('notification', () => got.push('p1'));
    otherHotel.s.on('notification', () => got.push('p2'));
    traveller.s.on('notification', () => got.push('c1'));
    otherTraveller.s.on('notification', () => got.push('c2'));

    app.get(RealtimeGateway).publish(['org:org-riads', 'role:ADMIN'], sample);
    app.get(RealtimeGateway).publish(['user:c1'], sample);
    await new Promise((r) => setTimeout(r, 200));
    expect(got.sort()).toEqual(['c1', 'p1']);
  });

  it('closes the socket when the access token expires', async () => {
    const s = connect({ token: await token('u2', ['PARTNER'], '2s', privateKey, 'org-riads') });
    await once(s, 'ready');
    await Promise.all([once(s, 'session_expired'), once(s, 'disconnect')]);
  }, 10_000);
});
