import request from 'supertest';
import { login, makeApp, PARTNER, startUpstream } from './helpers';

describe('GDPR account deletion (e2e)', () => {
  const traveller = { fullName: 'Alice Traveller', email: 'alice@safarhub.test', password: 'Alice-Long-Passphrase-1' };

  async function setup() {
    const upstream = await startUpstream();
    const { app } = await makeApp({ BOOKING_API_URL: upstream.url });
    const http = () => request(app.getHttpServer());
    await http().post('/auth/register').send(traveller).expect(201);
    const session = await login(app, { email: traveller.email, password: traveller.password });
    const close = async () => {
      await app.close();
      await new Promise((r) => upstream.server.close(r));
    };
    return { upstream, app, http, session, close };
  }

  it('asks for the password, anonymises bookings first, then deletes the account and its sessions', async () => {
    const { upstream, http, session, close } = await setup();
    try {
      upstream.replies.set('DELETE /api/account', { status: 200, body: { anonymizedBookings: 2 } });
      const del = () => http().delete('/auth/me').set('Authorization', `Bearer ${session.accessToken}`);
      await del().send({}).expect(400);
      await del().send({ password: 'not-my-password' }).expect(401);
      expect(upstream.received).toHaveLength(0);

      const res = await del().send({ password: traveller.password }).expect(204);
      expect(([] as string[]).concat(res.headers['set-cookie']).join(';')).toMatch(/sh_refresh=;/);
      const call = upstream.received[0];
      expect(`${call.method} ${call.url}`).toBe('DELETE /api/account');
      expect(call.headers.authorization).toBe(`Bearer ${session.accessToken}`);

      await http().post('/auth/login').send({ email: traveller.email, password: traveller.password }).expect(401);
      await http().post('/auth/refresh').set('X-SafarHub-CSRF', '1').set('Cookie', session.cookie).expect(401);
      // The e-mail can be used again.
      await http().post('/auth/register').send(traveller).expect(201);
    } finally {
      await close();
    }
  });

  it('keeps everything while a stay is still to come', async () => {
    const { upstream, http, session, close } = await setup();
    try {
      upstream.replies.set('DELETE /api/account', { status: 409, body: { detail: 'Cancel your upcoming bookings before deleting your account.', bookings: ['SH-ABCDEFGH'] } });
      const res = await http().delete('/auth/me').set('Authorization', `Bearer ${session.accessToken}`).send({ password: traveller.password }).expect(409);
      expect(res.body).toMatchObject({ message: 'Cancel your upcoming bookings before deleting your account.', bookings: ['SH-ABCDEFGH'] });
      await http().post('/auth/login').send({ email: traveller.email, password: traveller.password }).expect(200);
    } finally {
      await close();
    }
  });

  it('is for travellers only', async () => {
    const { http, app, close } = await setup();
    try {
      const partner = await login(app, PARTNER);
      await http().delete('/auth/me').set('Authorization', `Bearer ${partner.accessToken}`).send({ password: PARTNER.password }).expect(403);
      await http().delete('/auth/me').send({ password: 'x' }).expect(401);
    } finally {
      await close();
    }
  });
});
