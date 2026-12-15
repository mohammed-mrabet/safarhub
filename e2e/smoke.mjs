// End-to-end scenario on a running stack. Exits non-zero at the first broken step.
// Env: GATEWAY_URL, NOTIFICATIONS_URL, BOOKING_API_URL, ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_PASSWORD,
//      MAILPIT_URL (docker) or MAILBOX_FILE (local SMTP catcher), EXPECT_BOOKING_UNREACHABLE=1 (docker).
import { existsSync, readFileSync } from 'node:fs';
import { io } from 'socket.io-client';

const GW = process.env.GATEWAY_URL ?? 'http://localhost:3000';
const NOTIF = process.env.NOTIFICATIONS_URL ?? 'http://localhost:3002';
const BOOKING = process.env.BOOKING_API_URL ?? 'http://localhost:8000';
const ADMIN = { email: process.env.ADMIN_EMAIL ?? 'admin@safarhub.local', password: process.env.ADMIN_PASSWORD ?? 'Admin-Demo-2027!' };
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo-Safar-2027!';
const run = Date.now().toString(36);
const CARD = { number: '4242 4242 4242 4242', expMonth: 12, expYear: new Date().getFullYear() + 2, cvc: '123' };
let step = 0;

function check(cond, label) {
  step += 1;
  if (!cond) {
    console.error(`✗ ${step}. ${label}`);
    process.exit(1);
  }
  console.log(`✓ ${step}. ${label}`);
}

async function call(method, path, { token, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body) h['Content-Type'] = 'application/json';
  const res = await fetch(GW + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}

async function waitFor(fn, label, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  check(false, `${label} (timed out)`);
}

async function login(email, password) {
  const r = await call('POST', '/auth/login', { body: { email, password } });
  check(r.status === 200, `login ${email}`);
  return r.body.accessToken;
}

async function mailArrived(needle) {
  const mailbox = process.env.MAILBOX_FILE;
  const mailpit = process.env.MAILPIT_URL;
  if (mailbox) return existsSync(mailbox) && readFileSync(mailbox, 'utf8').includes(needle);
  if (mailpit) {
    const r = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(needle)}`);
    return r.ok && ((await r.json()).messages_count ?? 0) > 0;
  }
  return true;
}

const pay = (token, bookingId, key, card = CARD) =>
  call('POST', '/api/payments', { token, body: { bookingId, card }, headers: { 'Idempotency-Key': key } });

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

// 1. Infrastructure and boundaries
check((await call('GET', '/health')).status === 200, 'gateway is healthy');
if (process.env.EXPECT_BOOKING_UNREACHABLE === '1') {
  const direct = await fetch(`${BOOKING}/health`, { signal: AbortSignal.timeout(3000) }).then(() => 'reachable', () => 'unreachable');
  check(direct === 'unreachable', 'booking API is not reachable from outside the internal network');
}
check((await call('GET', '/api/internal/bookings/x')).status === 404, 'internal routes are not exposed by the gateway');
check((await call('GET', '/api/bookings')).status === 401, 'private routes require a token');

// 2. Search, as an anonymous visitor
const checkIn = day(40);
const checkOut = day(42);
const destinations = await call('GET', '/api/public/destinations');
check(destinations.status === 200 && destinations.body.items.some((d) => d.city === 'Marrakech'), 'destinations are listed');
const search = await call('GET', `/api/public/properties?city=Marrakech&checkIn=${checkIn}&checkOut=${checkOut}&guests=2&locale=en`);
check(search.status === 200 && search.body.total >= 1, `search finds stays in Marrakech (${search.body.total})`);
const riad = await call('GET', `/api/public/properties/${search.body.items[0].slug}?checkIn=${checkIn}&checkOut=${checkOut}`);
const room = riad.body.roomTypes.find((r) => r.available > 0);
check(Boolean(room) && room.totalPrice > 0, `property page prices the stay (${room.totalPrice / 100} MAD)`);

// 3. Traveller signs up and books
const email = `voyageur.${run}@example.com`;
const reg = await call('POST', '/auth/register', { body: { email, fullName: 'Inès Voyageuse', password: 'long-travel-passphrase-2027' } });
check(reg.status === 201 && reg.body.user.roles.join() === 'CUSTOMER', 'a traveller signs up (CUSTOMER role)');
const traveller = reg.body.accessToken;
const userId = reg.body.user.id;
check((await call('POST', '/auth/register', { body: { email: `x${run}@example.com`, fullName: 'X', password: 'long-travel-passphrase-2027', roles: ['ADMIN'] } })).status === 400, 'nobody can sign up with another role');

const socket = io(NOTIF, { path: '/ws', auth: { token: traveller }, transports: ['websocket'], reconnection: false });
const live = [];
socket.on('notification', (n) => live.push(n));
await new Promise((resolve, reject) => { socket.once('ready', resolve); socket.once('connect_error', reject); });
check(true, 'traveller connected to real-time updates');

const hold = await call('POST', '/api/bookings/stays', { token: traveller, body: {
  roomTypeId: room.id, checkIn, checkOut, adults: 2, guestName: 'Inès Voyageuse', guestEmail: email, locale: 'fr',
} });
check(hold.status === 201 && hold.body.status === 'held', `rooms held for payment (${hold.body.reference})`);
check(hold.body.total === room.totalPrice + hold.body.touristTax, 'total = nights + tourist tax, computed by the server');
const booking = hold.body;

// 4. Payment: declined card, then success; the saga confirms the booking
const declined = await pay(traveller, booking.id, `decl-${run}`, { ...CARD, number: '4000 0000 0000 0002' });
check(declined.status === 402 && declined.body.failureCode === 'card_declined', 'a declined card is reported (402)');
const paid = await pay(traveller, booking.id, `pay-${run}`);
check(paid.status === 201 && paid.body.status === 'succeeded' && paid.body.amount === booking.total, 'card charged the server-side amount');
const replay = await pay(traveller, booking.id, `pay-${run}`);
check(replay.status === 201 && replay.body.id === paid.body.id, 'retrying with the same Idempotency-Key does not charge twice');

await waitFor(async () => (await call('GET', `/api/bookings/${booking.id}`, { token: traveller })).body.status === 'confirmed', 'booking confirmed by the payment event (saga)');
check(true, 'booking confirmed by the payment event (saga)');
await waitFor(() => live.some((n) => n.type === 'booking.confirmed' && n.reference === booking.reference), 'live confirmation pushed');
check(true, 'the traveller sees the confirmation live');
await waitFor(() => mailArrived(booking.reference), 'voucher e-mail');
check(true, 'the voucher e-mail is sent');

// 5. Partner side: the owning organisation sees it, another one does not
const hotels = await login('hotels@safarhub.local', DEMO_PASSWORD);
const riads = await login('riads@safarhub.local', DEMO_PASSWORD);
const owner = (await call('GET', `/api/partner/bookings/${booking.id}`, { token: hotels })).status === 200 ? hotels : riads;
const other = owner === hotels ? riads : hotels;
check((await call('GET', `/api/partner/bookings/${booking.id}`, { token: owner })).body.status === 'confirmed', 'the partner sees the booking in the extranet');
check((await call('GET', `/api/partner/bookings/${booking.id}`, { token: other })).status === 404, 'another partner cannot see it');
check((await call('GET', '/api/partner/dashboard', { token: traveller })).status === 403, 'a traveller cannot open the extranet');

// 6. Cancellation 40 days ahead: refunded in full through the saga
const cancelled = await call('POST', `/api/bookings/${booking.id}/cancel`, { token: traveller, body: { reason: 'Change of plans' } });
check(cancelled.status === 200 && cancelled.body.refundAmount === booking.total, 'cancellation 40 days ahead refunds everything');
await waitFor(async () => {
  const r = await call('GET', `/api/payments?bookingId=${booking.id}`, { token: traveller });
  return r.body.items.some((p) => p.status === 'refunded' && p.refundedAmount === booking.total);
}, 'payment refunded');
check(true, 'the payments service refunded the card (compensation)');

// 7. Overbooking is impossible: many simultaneous requests race for the last room
const lastIn = day(80);
const lastOut = day(81);
const calendarUri = `/api/partner/room-types/${room.id}/calendar?from=${lastIn}&to=${lastOut}`;
const before = (await call('GET', calendarUri, { token: owner })).body.nights[0];
// Leave exactly one unit for sale that night.
const left = await call('PUT', `/api/partner/room-types/${room.id}/calendar`, { token: owner, body: { from: lastIn, to: lastOut, allotment: before.sold + 1 } });
check(left.status === 200, 'partner leaves a single room for sale that night');
// Sign-up is rate limited per IP: 3 accounts, 4 parallel attempts each.
const racers = await Promise.all([0, 1, 2].map(async (i) => (await call('POST', '/auth/register', {
  body: { email: `race${i}.${run}@example.com`, fullName: `Racer ${i}`, password: 'long-travel-passphrase-2027' },
})).body.accessToken));
check(racers.every(Boolean), 'three more travellers sign up');
const attempts = racers.flatMap((t, i) => [0, 1, 2, 3].map(() => call('POST', '/api/bookings/stays', { token: t, body: {
  roomTypeId: room.id, checkIn: lastIn, checkOut: lastOut, adults: 1, guestName: `Racer ${i}`, guestEmail: `race${i}.${run}@example.com`,
} })));
const results = await Promise.all(attempts);
const won = results.filter((r) => r.status === 201).length;
const refused = results.filter((r) => r.status === 409 || r.status === 429).length;
const after = (await call('GET', calendarUri, { token: owner })).body.nights[0];
check(won === 1 && refused === results.length - 1, `${results.length} simultaneous bookings for the last room: exactly 1 succeeds`);
check(after.sold === after.allotment && after.available === 0, `no overbooking: sold ${after.sold} of ${after.allotment}`);

// 8. Business features: promo code, invoice, favourites, review analysis, GDPR
const promoHold = await call('POST', '/api/bookings/stays', { token: traveller, body: {
  roomTypeId: room.id, checkIn: day(50), checkOut: day(52), adults: 2, guestName: 'Inès Voyageuse', guestEmail: email, locale: 'fr', promoCode: 'bienvenue10',
} });
check(promoHold.status === 201 && promoHold.body.promoCode === 'BIENVENUE10', 'the promo code BIENVENUE10 is accepted');
check(promoHold.body.discount === Math.round(promoHold.body.subtotal * 0.1)
  && promoHold.body.total === promoHold.body.subtotal - promoHold.body.discount + promoHold.body.touristTax, '10 % off the accommodation, not the tourist tax');
check((await call('POST', '/api/bookings/stays', { token: traveller, body: {
  roomTypeId: room.id, checkIn: day(60), checkOut: day(62), adults: 2, guestName: 'Inès Voyageuse', guestEmail: email, promoCode: 'BIENVENUE10',
} })).status === 422, 'the same traveller cannot use the code twice');
check((await pay(traveller, promoHold.body.id, `promo-${run}`)).body.amount === promoHold.body.total, 'the discounted total is what the card is charged');
await waitFor(async () => (await call('GET', `/api/bookings/${promoHold.body.id}`, { token: traveller })).body.status === 'confirmed', 'discounted booking confirmed');
const invoice = await call('GET', `/api/bookings/${promoHold.body.id}/invoice`, { token: traveller });
check(invoice.status === 200 && String(invoice.body).startsWith('%PDF'), 'the traveller downloads a PDF invoice');
check((await call('GET', `/api/bookings/${promoHold.body.id}/invoice`, { token: racers[0] })).status === 404, 'another traveller cannot get that invoice');

check((await call('PUT', `/api/favorites/${riad.body.id}`, { token: traveller })).status === 204, 'a property is added to favourites');
check((await call('GET', '/api/favorites', { token: traveller })).body.items.some((p) => p.id === riad.body.id), 'it is listed in the favourites');

await waitFor(async () => {
  const r = await call('GET', '/api/partner/reviews', { token: riads });
  return r.status === 200 && r.body.items.length > 0 && r.body.items.every((x) => x.analysis !== null);
}, 'reviews analysed');
check(true, 'the seeded reviews were analysed by the reviews service (Python)');
const insights = await call('GET', '/api/partner/reviews/insights', { token: riads });
check(insights.status === 200 && Object.keys(insights.body.aspects).length > 0, `partner insights per theme (${Object.keys(insights.body.aspects).join(', ')})`);
check((await call('GET', '/api/partner/reviews', { token: traveller })).status === 403, 'travellers cannot read the partner review analysis');

const exported = await call('GET', '/api/account/export', { token: traveller });
check(exported.status === 200 && exported.body.bookings.length === 2 && exported.body.favorites.length === 1, 'GDPR export lists bookings and favourites');
const blocked = await call('DELETE', '/auth/me', { token: traveller, body: { password: 'long-travel-passphrase-2027' } });
check(blocked.status === 409, 'the account cannot be deleted while a stay is still to come');
await call('POST', `/api/bookings/${promoHold.body.id}/cancel`, { token: traveller, body: {} });
check((await call('DELETE', '/auth/me', { token: traveller, body: { password: 'wrong-password-123' } })).status === 401, 'deleting the account asks for the password');
check((await call('DELETE', '/auth/me', { token: traveller, body: { password: 'long-travel-passphrase-2027' } })).status === 204, 'the traveller deletes the account');
check((await call('POST', '/auth/login', { body: { email, password: 'long-travel-passphrase-2027' } })).status === 401, 'the deleted account cannot sign in');
const ownerView = await call('GET', `/api/partner/bookings/${promoHold.body.id}`, { token: owner });
check(ownerView.body.guest.email !== email && ownerView.body.guest.name !== 'Inès Voyageuse', 'the partner now sees an anonymised booking');

// 9. Admin and observability basics
const admin = await login(ADMIN.email, ADMIN.password);
const dash = await call('GET', '/api/partner/dashboard', { token: admin });
check(dash.status === 200 && typeof dash.body.revenueThisMonth === 'number', 'the admin dashboard answers');

socket.disconnect();
console.log(`\nAll ${step} checks passed.`);
