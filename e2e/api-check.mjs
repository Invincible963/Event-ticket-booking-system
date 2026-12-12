// Black-box QA checks of the business rules, run against a LIVE API (no mocks, no imports from src/).
//
//   API_URL=http://localhost:4000 ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='Admin123!' node e2e/api-check.mjs
//
// Needs the seeded admin account (python manage.py seed in backend/). Creates its own users/events with unique
// codes, so it is safe to run repeatedly against the same database.

const API = process.env.API_URL ?? 'http://localhost:4000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin123!';
const run = Date.now().toString(36);

let passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failures.push(`${name} ${detail}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`);
}

async function call(method, path, { token, body, raw } = {}) {
  if (method === 'GET' || method === 'HEAD') body = undefined; // fetch forbids a body on GET
  const res = await fetch(`${API}/api${path}`, {
    method,
    headers: { ...(body !== undefined || raw ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON */
  }
  return { status: res.status, body: json, text, headers: res.headers };
}

const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();
const DAY = 86_400_000;

async function register(label) {
  const email = `qa-${label}-${run}@example.com`;
  const r = await call('POST', '/auth/register', { body: { name: `QA ${label}`, email, password: 'Passw0rd!x' } });
  return { token: r.body?.token, id: r.body?.user?.id, email, res: r };
}

let n = 0;
const newEvent = async (adminToken, over = {}) =>
  (
    await call('POST', '/events', {
      token: adminToken,
      body: { code: `QA-${run}-${++n}`, name: `QA Event ${n}`, venue: 'QA Hall', category: 'concert', startsAt: iso(30 * DAY), price: 12.34, seatsAvailable: 10, ...over },
    })
  ).body;
const getEvent = async (token, id) => (await call('GET', '/events', { token })).body.find((e) => e.id === id);

// ---------------------------------------------------------------- setup
const adminLogin = await call('POST', '/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
if (adminLogin.status !== 200) {
  console.error('Cannot log in as admin. Run `python manage.py seed` in backend/ first.', adminLogin.body);
  process.exit(2);
}
const admin = adminLogin.body.token;
const alice = await register('alice');
const bob = await register('bob');

// ---------------------------------------------------------------- AUTH
console.log('\n# Authentication & authorisation');
check('register returns 201 + token + role=user', alice.res.status === 201 && alice.token && alice.res.body.user.role === 'user');
check('response never contains a password/hash', !/password|hash/i.test(alice.res.text));
const selfAdmin = await call('POST', '/auth/register', { body: { name: 'Mallory', email: `qa-mal-${run}@example.com`, password: 'Passw0rd!x', role: 'admin' } });
check('cannot self-register as admin', selfAdmin.status === 201 && selfAdmin.body.user.role === 'user');
check('duplicate email -> 409', (await call('POST', '/auth/register', { body: { name: 'x', email: alice.email.toUpperCase(), password: 'Passw0rd!x' } })).status === 409);
check('wrong password -> 401', (await call('POST', '/auth/login', { body: { email: alice.email, password: 'nope-nope-nope' } })).status === 401);
check('login ok -> 200 + token', (await call('POST', '/auth/login', { body: { email: alice.email, password: 'Passw0rd!x' } })).body?.token?.length > 20);

const ev = await newEvent(admin);
const protectedCalls = [
  ['GET', '/events'], ['GET', '/events/search'], ['POST', '/events'], ['PUT', `/events/${ev.id}`], ['DELETE', `/events/${ev.id}`],
  ['POST', `/events/${ev.id}/book`], ['POST', `/events/${ev.id}/add-seats`], ['GET', '/bookings/me'], ['POST', '/bookings/1/cancel'],
];
for (const [m, p] of protectedCalls) {
  const r = await call(m, p, { body: {} });
  check(`no token -> 401: ${m} ${p.replace(/\d+/g, ':id')}`, r.status === 401, `got ${r.status}`);
}
check('garbage token -> 401', (await call('GET', '/events', { token: 'abc.def.ghi' })).status === 401);
for (const [m, p, body] of [['POST', '/events', {}], ['PUT', `/events/${ev.id}`, {}], ['DELETE', `/events/${ev.id}`], ['POST', `/events/${ev.id}/add-seats`, { seats: 1 }]]) {
  const r = await call(m, p, { token: alice.token, body });
  check(`user (non-admin) -> 403: ${m} ${p.replace(/\d+/g, ':id')}`, r.status === 403, `got ${r.status}`);
}

// ---------------------------------------------------------------- EVENT RULES
console.log('\n# Event rules');
const dupCode = await call('POST', '/events', { token: admin, body: { code: ev.code.toLowerCase(), name: 'x', venue: 'x', category: 'concert', startsAt: iso(DAY), price: 1, seatsAvailable: 1 } });
check('duplicate code on create (case-insensitive) -> 409 with clear message', dupCode.status === 409 && /code/i.test(dupCode.body?.error?.message ?? ''), JSON.stringify(dupCode.body));
const other = await newEvent(admin);
const dupUpdate = await call('PUT', `/events/${other.id}`, { token: admin, body: { ...other, code: ev.code } });
check('duplicate code on update -> 409', dupUpdate.status === 409, `got ${dupUpdate.status}`);
const sameCode = await call('PUT', `/events/${other.id}`, { token: admin, body: { ...other, name: 'Renamed' } });
check('update keeping own code -> 200', sameCode.status === 200 && sameCode.body.name === 'Renamed');
check('event has id, code, name, venue, category, startsAt, price, seatsAvailable', ['id', 'code', 'name', 'venue', 'category', 'startsAt', 'price', 'seatsAvailable'].every((k) => k in ev));
check('missing fields -> 400', (await call('POST', '/events', { token: admin, body: { code: 'X' } })).status === 400);
check('malformed JSON -> 400 (not 500)', (await call('POST', '/auth/login', { raw: '{oops' })).status === 400);
check('unknown event id -> 404', (await call('PUT', '/events/999999', { token: admin, body: ev })).status === 404);

// ---------------------------------------------------------------- LISTING & SEARCH
console.log('\n# Listing and search');
const past = await newEvent(admin, { startsAt: iso(-DAY), seatsAvailable: 5 });
const list = (await call('GET', '/events', { token: alice.token })).body;
check('past event is not in upcoming list', !list.some((e) => e.id === past.id));
check('list is sorted by date ascending', list.every((e, i) => i === 0 || list[i - 1].startsAt <= e.startsAt));
const uniq = `zz${run}`;
const s1 = await newEvent(admin, { name: `Alpha ${uniq}`, venue: `Venue-${uniq}`, category: 'theatre', price: 10, startsAt: iso(10 * DAY) });
const s2 = await newEvent(admin, { name: `Beta ${uniq}`, venue: `Venue-${uniq}`, category: 'sports', price: 100, startsAt: iso(20 * DAY) });
const q = async (qs) => (await call('GET', `/events/search?${qs}`, { token: alice.token })).body?.map?.((e) => e.id) ?? 'ERR';
check('search by name', JSON.stringify(await q(`name=alpha ${uniq}`)) === JSON.stringify([s1.id]));
check('search by venue', JSON.stringify(await q(`venue=venue-${uniq}`)) === JSON.stringify([s1.id, s2.id]));
check('search by category', (await q(`category=sports&venue=venue-${uniq}`)).join() === String(s2.id));
check('search by price range', (await q(`venue=venue-${uniq}&minPrice=50&maxPrice=150`)).join() === String(s2.id));
check('search by date range', (await q(`venue=venue-${uniq}&from=${encodeURIComponent(iso(5 * DAY))}&to=${encodeURIComponent(iso(15 * DAY))}`)).join() === String(s1.id));
check('search with inverted price range -> 400', (await call('GET', '/events/search?minPrice=9&maxPrice=1', { token: alice.token })).status === 400);
check('search with SQL metacharacters is harmless', (await call('GET', `/events/search?name=${encodeURIComponent("' OR 1=1 --")}`, { token: alice.token })).body?.length === 0);

// ---------------------------------------------------------------- BOOKING RULES
console.log('\n# Booking rules');
const bk = await newEvent(admin, { price: 12.34, seatsAvailable: 10 });
const seats = async () => (await getEvent(alice.token, bk.id)).seatsAvailable;
for (const bad of [0, -1, 1.5, '2', null, 'abc']) {
  const r = await call('POST', `/events/${bk.id}/book`, { token: alice.token, body: { tickets: bad } });
  check(`invalid ticket count ${JSON.stringify(bad)} -> 400, seats unchanged`, r.status === 400 && (await seats()) === 10, `status ${r.status}`);
}
// A huge but whole number is a valid *count* that simply exceeds the seats left -> rejected, seats untouched.
const huge = await call('POST', `/events/${bk.id}/book`, { token: alice.token, body: { tickets: 1e21 } });
check('absurdly large ticket count rejected, seats unchanged', huge.status >= 400 && (await seats()) === 10, `status ${huge.status}`);
check('missing tickets field -> 400', (await call('POST', `/events/${bk.id}/book`, { token: alice.token, body: {} })).status === 400);
const tooMany = await call('POST', `/events/${bk.id}/book`, { token: alice.token, body: { tickets: 11 } });
check('more tickets than seats -> 409, seats unchanged', tooMany.status === 409 && (await seats()) === 10, JSON.stringify(tooMany.body));

const b1 = await call('POST', `/events/${bk.id}/book`, { token: alice.token, body: { tickets: 3 } });
check('book 3 -> 201 confirmed', b1.status === 201 && b1.body.status === 'confirmed');
check('booking record stores user, event, tickets, total, bookedAt, status', b1.body.userId === alice.id && b1.body.eventId === bk.id && b1.body.tickets === 3 && !!Date.parse(b1.body.bookedAt));
check('total = price(12.34) x 3 = 37.02 (no float drift)', b1.body.totalPrice === 37.02, String(b1.body.totalPrice));
check('seats decreased by 3', (await seats()) === 7);
await call('PUT', `/events/${bk.id}`, { token: admin, body: { ...bk, price: 99, seatsAvailable: 7 } });
const mine = (await call('GET', '/bookings/me', { token: alice.token })).body;
check('price change later does not alter an existing booking total', mine.find((b) => b.id === b1.body.id)?.totalPrice === 37.02);

const pastBook = await call('POST', `/events/${past.id}/book`, { token: alice.token, body: { tickets: 1 } });
check('booking a past event -> 409', pastBook.status === 409, `got ${pastBook.status}`);

const exact = await call('POST', `/events/${bk.id}/book`, { token: bob.token, body: { tickets: 7 } });
check('booking exactly the remaining seats succeeds', exact.status === 201 && (await seats()) === 0);
check('sold-out event rejects booking', (await call('POST', `/events/${bk.id}/book`, { token: bob.token, body: { tickets: 1 } })).status === 409);

// ---------------------------------------------------------------- MY BOOKINGS / IDOR
console.log('\n# My bookings and ownership');
const aliceList = (await call('GET', '/bookings/me', { token: alice.token })).body;
const bobList = (await call('GET', '/bookings/me', { token: bob.token })).body;
check("each user sees only their own bookings", aliceList.every((b) => b.userId === alice.id) && bobList.every((b) => b.userId === bob.id));
check('bookings include event details and canCancel flag', aliceList[0].event?.name && typeof aliceList[0].canCancel === 'boolean');
const idor = await call('POST', `/bookings/${b1.body.id}/cancel`, { token: bob.token });
check("IDOR: bob cannot cancel alice's booking -> 403", idor.status === 403, `got ${idor.status}`);
const idorAdmin = await call('POST', `/bookings/${b1.body.id}/cancel`, { token: admin });
check("admin cannot cancel someone else's booking -> 403", idorAdmin.status === 403, `got ${idorAdmin.status}`);
check('unknown booking -> 404', (await call('POST', '/bookings/99999999/cancel', { token: alice.token })).status === 404);

// ---------------------------------------------------------------- CANCELLATION
console.log('\n# Cancellation');
const before = await seats();
const c1 = await call('POST', `/bookings/${b1.body.id}/cancel`, { token: alice.token });
check('owner cancels -> 200, status cancelled', c1.status === 200 && c1.body.status === 'cancelled' && !!c1.body.cancelledAt);
check('tickets returned to seats (+3)', (await seats()) === before + 3);
const c2 = await call('POST', `/bookings/${b1.body.id}/cancel`, { token: alice.token });
check('cancelling twice -> 409 and seats not returned twice', c2.status === 409 && (await seats()) === before + 3);
const cancelledView = (await call('GET', '/bookings/me', { token: alice.token })).body.find((b) => b.id === b1.body.id);
check('cancelled booking is listed with canCancel=false', cancelledView?.status === 'cancelled' && cancelledView.canCancel === false);

// Cancelling a booking for an event that has already started (create near-future event, wait for it to start).
const soon = await newEvent(admin, { startsAt: iso(2500), seatsAvailable: 3 });
const sb = await call('POST', `/events/${soon.id}/book`, { token: alice.token, body: { tickets: 1 } });
check('can book an event that has not started yet', sb.status === 201, `got ${sb.status}`);
await new Promise((r) => setTimeout(r, 3000));
const lateCancel = await call('POST', `/bookings/${sb.body?.id}/cancel`, { token: alice.token });
check('cancel after event start -> 409', lateCancel.status === 409, `got ${lateCancel.status}`);
check('booking after event start -> 409', (await call('POST', `/events/${soon.id}/book`, { token: bob.token, body: { tickets: 1 } })).status === 409);

// ---------------------------------------------------------------- ADD SEATS / DELETE
console.log('\n# Add seats and delete');
const add = await call('POST', `/events/${bk.id}/add-seats`, { token: admin, body: { seats: 50 } });
check('admin add-seats 50 -> seats += 50', add.status === 200 && add.body.seatsAvailable === before + 3 + 50, JSON.stringify(add.body));
for (const bad of [0, -5, 2.5, '5']) {
  check(`add-seats rejects ${JSON.stringify(bad)} -> 400`, (await call('POST', `/events/${bk.id}/add-seats`, { token: admin, body: { seats: bad } })).status === 400);
}
check('add-seats on unknown event -> 404', (await call('POST', '/events/999999/add-seats', { token: admin, body: { seats: 5 } })).status === 404);
const delBlocked = await call('DELETE', `/events/${bk.id}`, { token: admin });
check('delete event with confirmed bookings -> 409', delBlocked.status === 409, `got ${delBlocked.status}`);
const clean = await newEvent(admin);
check('delete event without bookings -> 204', (await call('DELETE', `/events/${clean.id}`, { token: admin })).status === 204);
check('deleted event is gone (update -> 404)', (await call('PUT', `/events/${clean.id}`, { token: admin, body: clean })).status === 404);

// ---------------------------------------------------------------- CONCURRENCY
console.log('\n# Concurrency');
const hot = await newEvent(admin, { seatsAvailable: 10 });
const users = [alice, bob];
const results = await Promise.all(Array.from({ length: 40 }, (_, i) => call('POST', `/events/${hot.id}/book`, { token: users[i % 2].token, body: { tickets: 1 } })));
const okCount = results.filter((r) => r.status === 201).length;
check('40 parallel bookings for 10 seats -> exactly 10 succeed', okCount === 10, `succeeded=${okCount}`);
check('no seats left and never negative', (await getEvent(alice.token, hot.id)).seatsAvailable === 0);
const hotBookings = [...(await call('GET', '/bookings/me', { token: alice.token })).body, ...(await call('GET', '/bookings/me', { token: bob.token })).body].filter((b) => b.eventId === hot.id);
check('booking rows match seats sold (10 tickets)', hotBookings.reduce((s, b) => s + b.tickets, 0) === 10);

// ---------------------------------------------------------------- HARDENING
console.log('\n# Hardening');
const big = await call('POST', '/auth/register', { raw: JSON.stringify({ name: 'x'.repeat(200_000), email: 'a@b.co', password: 'Passw0rd!x' }) });
check('oversized body rejected (413/400), not processed', [400, 413].includes(big.status), `got ${big.status}`);
check('no X-Powered-By header', !big.headers.get('x-powered-by'));
check('security headers present (helmet)', !!big.headers.get('x-content-type-options'));
const notFound = await call('GET', '/nope', { token: alice.token });
check('unknown route -> JSON 404 envelope', notFound.status === 404 && notFound.body?.error?.code === 'NOT_FOUND');
const errBody = JSON.stringify((await call('GET', '/events/abc', { token: admin })).body ?? '');
check('error responses leak no stack traces', !/at .*\(.*:\d+/.test(errBody) && !/node_modules/.test(errBody));

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('\nFAILURES:\n - ' + failures.join('\n - '));
  process.exit(1);
}
