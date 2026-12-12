// Match requests from the public link (docs/decisions/0016-match-requests.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { addDays } from '../src/logic.js';

let t, admin, alice, bob, adminCookie, aliceCookie, bobCookie, token;

before(async () => {
  t = await startTestServer({ config: { requestRateMax: 1000, requestDailyMax: 1000 } });
  admin = t.addMember('Boss', 'admin');
  alice = t.addMember('Alice');
  bob = t.addMember('Bob');
  adminCookie = await t.login(admin);
  aliceCookie = await t.login(alice);
  bobCookie = await t.login(bob);
  await t.req('PATCH', '/api/admin/team', { cookie: adminCookie, body: { min_players: 2 } });
  token = (await t.req('POST', '/api/admin/public-link', { cookie: adminCookie, body: {} })).json.link.split('/p/')[1];
  // Alice + Bob both available today 20:00 and 21:00 -> those times are open on the public page
  for (const cookie of [aliceCookie, bobCookie]) {
    await t.req('PUT', '/api/my', { cookie, body: { days: [{ date: t.today, available: ['20:00', '21:00'] }] } });
  }
});
after(() => t.close());

const send = (body, tok = token) => t.req('POST', `/api/public/${tok}/requests`, { body });
const publicDay = async () => (await t.req('GET', `/api/public/${token}`)).json.days.find((d) => d.date === t.today);
const adminList = async () => (await t.req('GET', '/api/admin/requests', { cookie: adminCookie })).json.requests;

test('an opponent requests an open time; it shows as requested without names', async () => {
  assert.deepEqual((await publicDay()).times, ['20:00', '21:00']);
  const r = await send({ team_name: 'Rivals', contact: '_rival', note: 'Could we start at 20:15?', date: t.today, time: '20:00' });
  assert.equal(r.status, 200, r.text);
  const day = await publicDay();
  assert.deepEqual(day.times, ['21:00']);
  assert.deepEqual(day.requested, ['20:00']);
  const pub = await t.req('GET', `/api/public/${token}`);
  for (const secret of ['Rivals', '_rival', '20:15']) assert.ok(!pub.text.includes(secret), `${secret} leaked publicly`);
  // the same time can't be requested twice
  assert.equal((await send({ team_name: 'Others', date: t.today, time: '20:00' })).status, 409);
});

test('only open times on the shown week can be requested', async () => {
  assert.equal((await send({ team_name: 'X', date: t.today, time: '17:00' })).status, 409); // nobody available
  assert.equal((await send({ team_name: 'X', date: addDays(t.today, -1), time: '20:00' })).status, 400); // past
  assert.equal((await send({ team_name: 'X', date: addDays(t.today, 30), time: '20:00' })).status, 400); // not this week
  assert.equal((await send({ date: t.today, time: '21:00' })).status, 400); // no team name
  assert.equal((await send({ team_name: 'X' })).status, 400); // another time needs a note
  assert.equal((await send({ team_name: 'X', note: 'n'.repeat(301) })).status, 400);
  assert.equal((await send({ team_name: 'X', note: 'hi' }, 'wrong-token')).status, 404);
});

test('suggesting another time needs only a team name and a note', async () => {
  const r = await send({ team_name: 'Late Team', note: 'Could you play Thursday instead?' });
  assert.equal(r.status, 200, r.text);
  const other = (await adminList()).find((x) => x.team_name === 'Late Team');
  assert.equal(other.date, null);
  assert.equal(other.contact, null);
  assert.equal(other.status, 'open');
});

test('players see requests in the Team view without the contact; admins see the contact', async () => {
  const ov = await t.req('GET', `/api/overview?from=${t.today}&to=${t.today}`, { cookie: aliceCookie });
  assert.equal(ov.status, 200);
  const req = ov.json.requests.find((x) => x.team_name === 'Rivals');
  assert.equal(req.time, '20:00');
  assert.equal(req.note, 'Could we start at 20:15?');
  assert.ok(!ov.text.includes('_rival'), 'contact is admin-only');
  assert.equal((await adminList()).find((x) => x.team_name === 'Rivals').contact, '_rival');
  // admins get the open count for the tab badge; players don't
  assert.equal((await t.req('GET', '/api/me', { cookie: adminCookie })).json.open_requests, 2);
  assert.equal((await t.req('GET', '/api/me', { cookie: aliceCookie })).json.open_requests, undefined);
});

test('accept books the time; cancel frees it; status changes follow the rules', async () => {
  const rivals = (await adminList()).find((x) => x.team_name === 'Rivals');
  const patch = (id, status, cookie = adminCookie) => t.req('PATCH', `/api/admin/requests/${id}`, { cookie, body: { status } });
  assert.equal((await patch(rivals.id, 'accepted', aliceCookie)).status, 403);
  assert.equal((await patch(rivals.id, 'cancelled')).status, 400); // open -> cancelled not allowed
  assert.equal((await patch(rivals.id, 'accepted')).status, 200);
  assert.deepEqual((await publicDay()).booked, ['20:00']);
  const after = (await adminList()).find((x) => x.id === rivals.id);
  assert.equal(after.status, 'accepted');
  assert.equal(after.decided_by, 'Boss');
  assert.equal((await patch(rivals.id, 'declined')).status, 400); // accepted -> declined not allowed
  assert.equal((await patch(rivals.id, 'cancelled')).status, 200);
  const day = await publicDay();
  assert.deepEqual(day.booked, []);
  assert.deepEqual(day.times, ['20:00', '21:00']);
  // decline an open one
  const late = (await adminList()).find((x) => x.team_name === 'Late Team');
  assert.equal((await patch(late.id, 'declined')).status, 200);
  assert.equal((await t.req('GET', '/api/me', { cookie: adminCookie })).json.open_requests, 0);
});

test('admins can add a booking by hand, at any start time', async () => {
  const add = (body, cookie = adminCookie) => t.req('POST', '/api/admin/requests', { cookie, body });
  assert.equal((await add({ team_name: 'Discord Team', date: t.today, time: '20:15' }, aliceCookie)).status, 403);
  assert.equal((await add({ team_name: 'Discord Team', note: 'no date' })).status, 400); // a booking needs date and time
  assert.equal((await add({ date: t.today, time: '20:15' })).status, 400); // team name required
  // an open request for 21:00 gets declined when an admin books 21:00 by hand
  assert.equal((await send({ team_name: 'Waiting', date: t.today, time: '21:00' })).status, 200);
  assert.equal((await add({ team_name: 'Discord Team', date: t.today, time: '21:00', note: 'agreed in Discord' })).status, 200);
  assert.equal((await add({ team_name: 'Someone else', date: t.today, time: '21:00' })).status, 409); // already booked
  assert.equal((await adminList()).find((x) => x.team_name === 'Waiting').status, 'declined');
  const manual = (await adminList()).find((x) => x.team_name === 'Discord Team');
  assert.equal(manual.status, 'accepted');
  assert.equal(manual.decided_by, 'Boss');
  // a time that isn't a slot (20:15) is fine too, and shows as booked publicly and in the Team view
  assert.equal((await add({ team_name: 'Quarter Past', date: t.today, time: '20:15' })).status, 200);
  const day = await publicDay();
  assert.deepEqual(day.booked, ['20:15', '21:00']);
  assert.ok(!day.times.includes('21:00'));
  const ov = await t.req('GET', `/api/overview?from=${t.today}&to=${t.today}`, { cookie: bobCookie });
  assert.ok(ov.json.requests.some((x) => x.team_name === 'Quarter Past' && x.status === 'accepted'));
});

test('turning the public link off stops new requests', async () => {
  const fresh = (await t.req('POST', '/api/admin/public-link', { cookie: adminCookie, body: {} })).json.link.split('/p/')[1];
  assert.equal((await send({ team_name: 'X', note: 'hi' })).status, 404); // old link
  assert.equal((await send({ team_name: 'X', note: 'hi' }, fresh)).status, 200);
  await t.req('DELETE', '/api/admin/public-link', { cookie: adminCookie, body: {} });
  assert.equal((await send({ team_name: 'X', note: 'hi' }, fresh)).status, 404);
});

test('requests are rate limited per address', async () => {
  const s = await startTestServer({ config: { requestRateMax: 2, requestDailyMax: 1000 } });
  const a = s.addMember('Admin', 'admin');
  const c = await s.login(a);
  const tok = (await s.req('POST', '/api/admin/public-link', { cookie: c, body: {} })).json.link.split('/p/')[1];
  const go = () => s.req('POST', `/api/public/${tok}/requests`, { body: { team_name: 'Spam', note: 'hi' } });
  assert.equal((await go()).status, 200);
  assert.equal((await go()).status, 200);
  assert.equal((await go()).status, 429);
  s.close();
});
