import { INestApplication } from '@nestjs/common';
import { decodeJwt, generateKeyPair, SignJWT, UnsecuredJWT } from 'jose';
import request from 'supertest';
import { ADMIN, login, makeApp, PARTNER } from './helpers';

describe('Authentication (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    ({ app } = await makeApp());
  });
  afterEach(() => app.close());

  const http = () => request(app.getHttpServer());

  describe('login', () => {
    it('returns an access token and sets the refresh token only as an HttpOnly cookie', async () => {
      const res = await http().post('/auth/login').send(ADMIN).expect(200);
      expect(res.body.accessToken).toMatch(/^ey/);
      expect(res.body.user).toMatchObject({ email: ADMIN.email, roles: ['ADMIN'] });
      expect(res.body.refreshToken).toBeUndefined();
      expect(res.body.user.passwordHash).toBeUndefined();
      const cookie = ([] as string[]).concat(res.headers['set-cookie']).join(';');
      expect(cookie).toMatch(/sh_refresh=/);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/auth/);
    });

    it('treats the e-mail case-insensitively and rejects malformed addresses', async () => {
      await http().post('/auth/login').send({ ...ADMIN, email: '  ADMIN@SafarHub.test ' }).expect(400);
      await http().post('/auth/login').send({ ...ADMIN, email: 'ADMIN@SafarHub.test' }).expect(200);
    });

    it('gives the same answer for an unknown e-mail and a wrong password (no user enumeration)', async () => {
      const unknown = await http().post('/auth/login').send({ email: 'nobody@safarhub.test', password: 'x' });
      const wrong = await http().post('/auth/login').send({ email: ADMIN.email, password: 'wrong-password' });
      expect(unknown.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(unknown.body.message).toBe(wrong.body.message);
    });

    it('locks the account after repeated failures, even for the right password', async () => {
      for (let i = 0; i < 3; i++) {
        await http().post('/auth/login').send({ email: PARTNER.email, password: 'bad-password' }).expect(401);
      }
      const res = await http().post('/auth/login').send(PARTNER).expect(401);
      expect(res.body.message).toBe('Invalid credentials');
    });

    it('rejects malformed payloads and unexpected fields', async () => {
      await http().post('/auth/login').send({ email: 'not-an-email', password: 'x' }).expect(400);
      await http().post('/auth/login').send({ ...ADMIN, isAdmin: true }).expect(400);
    });

    it('rate-limits login attempts per client', async () => {
      const attempts = [];
      for (let i = 0; i < 6; i++) {
        attempts.push(await http().post('/auth/login').send({ email: 'x@safarhub.test', password: 'x' }));
      }
      expect(attempts.slice(0, 5).every((r) => r.status === 401)).toBe(true);
      expect(attempts[5].status).toBe(429);
    });
  });

  describe('refresh token rotation', () => {
    it('issues a new pair and accepts the new refresh token', async () => {
      const { cookie } = await login(app, ADMIN);
      const first = await http().post('/auth/refresh').set('Cookie', cookie).set('X-SafarHub-CSRF', '1').expect(200);
      const next = ([] as string[]).concat(first.headers['set-cookie'])[0].split(';')[0];
      expect(next).not.toBe(cookie);
      await http().post('/auth/refresh').set('Cookie', next).set('X-SafarHub-CSRF', '1').expect(200);
    });

    it('detects reuse of a rotated token and revokes the whole session', async () => {
      const { cookie } = await login(app, ADMIN);
      const first = await http().post('/auth/refresh').set('Cookie', cookie).set('X-SafarHub-CSRF', '1').expect(200);
      const legit = ([] as string[]).concat(first.headers['set-cookie'])[0].split(';')[0];

      // An attacker replays the old token...
      await http().post('/auth/refresh').set('Cookie', cookie).set('X-SafarHub-CSRF', '1').expect(401);
      // ...so the legitimate (newer) token is revoked too.
      await http().post('/auth/refresh').set('Cookie', legit).set('X-SafarHub-CSRF', '1').expect(401);
    });

    it('requires the anti-CSRF header', async () => {
      const { cookie } = await login(app, ADMIN);
      await http().post('/auth/refresh').set('Cookie', cookie).expect(403);
    });

    it('rejects a missing or forged refresh token', async () => {
      await http().post('/auth/refresh').set('X-SafarHub-CSRF', '1').expect(401);
      await http().post('/auth/refresh').set('Cookie', 'sh_refresh=forged').set('X-SafarHub-CSRF', '1').expect(401);
    });

    it('logout revokes the session', async () => {
      const { cookie } = await login(app, ADMIN);
      await http().post('/auth/logout').set('Cookie', cookie).set('X-SafarHub-CSRF', '1').expect(204);
      await http().post('/auth/refresh').set('Cookie', cookie).set('X-SafarHub-CSRF', '1').expect(401);
    });
  });

  describe('access tokens', () => {
    it('/auth/me returns the current user', async () => {
      const { accessToken } = await login(app, PARTNER);
      const res = await http().get('/auth/me').set('Authorization', `Bearer ${accessToken}`).expect(200);
      expect(res.body).toMatchObject({ email: PARTNER.email, roles: ['PARTNER'] });
    });

    it('denies by default: no token, garbage token, tampered token', async () => {
      const { accessToken } = await login(app, PARTNER);
      await http().get('/auth/me').expect(401);
      await http().get('/auth/me').set('Authorization', 'Bearer garbage').expect(401);
      const [h, p, s] = accessToken.split('.');
      const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
      payload.roles = ['ADMIN'];
      const tampered = [h, Buffer.from(JSON.stringify(payload)).toString('base64url'), s].join('.');
      await http().get('/auth/users').set('Authorization', `Bearer ${tampered}`).expect(401);
    });

    it('rejects tokens signed with another key or with alg "none"', async () => {
      const { privateKey } = await generateKeyPair('RS256');
      const foreign = await new SignJWT({ email: ADMIN.email, roles: ['ADMIN'] })
        .setProtectedHeader({ alg: 'RS256' })
        .setSubject('x')
        .setIssuer('safarhub-gateway')
        .setAudience('safarhub')
        .setExpirationTime('5m')
        .sign(privateKey);
      await http().get('/auth/me').set('Authorization', `Bearer ${foreign}`).expect(401);

      const unsigned = new UnsecuredJWT({ roles: ['ADMIN'] })
        .setSubject('x')
        .setIssuer('safarhub-gateway')
        .setAudience('safarhub')
        .encode();
      await http().get('/auth/me').set('Authorization', `Bearer ${unsigned}`).expect(401);
    });
  });

  describe('user administration', () => {
    it('is reserved to administrators', async () => {
      const { accessToken } = await login(app, PARTNER);
      await http().get('/auth/users').set('Authorization', `Bearer ${accessToken}`).expect(403);
    });

    it('lets an administrator create a user, with a strong password policy', async () => {
      const { accessToken } = await login(app, ADMIN);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const base = { email: 'manager@safarhub.test', fullName: 'Hugo Manager', roles: ['CUSTOMER'] };

      await http().post('/auth/users').set(auth).send({ ...base, password: 'short' }).expect(400);
      await http().post('/auth/users').set(auth).send({ ...base, password: 'Password1234' }).expect(400);
      await http().post('/auth/users').set(auth).send({ ...base, password: 'long-enough-pass', roles: ['ROOT'] }).expect(400);
      await http().post('/auth/users').set(auth).send({ ...base, fullName: '<script>', password: 'long-enough-pass' }).expect(400);

      const created = await http().post('/auth/users').set(auth).send({ ...base, password: 'long-enough-pass' }).expect(201);
      expect(created.body).toMatchObject({ email: base.email, roles: ['CUSTOMER'] });
      await http().post('/auth/users').set(auth).send({ ...base, password: 'long-enough-pass' }).expect(409);
      await login(app, { email: base.email, password: 'long-enough-pass' });
    });

    it('requires an organisation for partner accounts and puts it in their tokens', async () => {
      const { accessToken } = await login(app, ADMIN);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const base = { email: 'kasbah@safarhub.test', fullName: 'Kasbah Owner', roles: ['PARTNER'], password: 'long-enough-pass' };
      await http().post('/auth/users').set(auth).send(base).expect(400);
      await http().post('/auth/users').set(auth).send({ ...base, orgId: 'bad org!' }).expect(400);
      const created = await http().post('/auth/users').set(auth).send({ ...base, orgId: 'org-kasbah' }).expect(201);
      expect(created.body.orgId).toBe('org-kasbah');

      const partner = await login(app, { email: base.email, password: base.password });
      const claims = decodeJwt(partner.accessToken);
      expect(claims).toMatchObject({ roles: ['PARTNER'], org: 'org-kasbah', name: 'Kasbah Owner' });
    });
  });

  describe('traveller sign-up', () => {
    const traveller = { email: 'Lina@Example.com', fullName: 'Lina Traveller', password: 'my-long-travel-passphrase' };

    it('creates a CUSTOMER account and signs it in; a client cannot choose its role', async () => {
      await http().post('/auth/register').send({ ...traveller, roles: ['ADMIN'] }).expect(400);
      await http().post('/auth/register').send({ ...traveller, orgId: 'org-x' }).expect(400);
      const res = await http().post('/auth/register').send(traveller).expect(201);
      expect(res.body.user).toMatchObject({ email: 'lina@example.com', roles: ['CUSTOMER'], orgId: null });
      expect(decodeJwt(res.body.accessToken)).toMatchObject({ roles: ['CUSTOMER'] });
      expect(decodeJwt(res.body.accessToken).org).toBeUndefined();
      expect(([] as string[]).concat(res.headers['set-cookie'] ?? []).join()).toMatch(/sh_refresh=.*HttpOnly/);
    });

    it('applies the password policy and refuses duplicates', async () => {
      await http().post('/auth/register').send({ ...traveller, password: 'short' }).expect(400);
      await http().post('/auth/register').send({ ...traveller, password: 'Password1234' }).expect(400);
      await http().post('/auth/register').send(traveller).expect(201);
      await http().post('/auth/register').send({ ...traveller, email: 'lina@example.com' }).expect(409);
    });
  });
});
