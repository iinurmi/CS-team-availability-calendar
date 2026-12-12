// Public availability link: anyone with the link sees available start times, never names.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { addDays, mondayOf } from '../src/logic.js';

let t, admin, alice, bob, adminCookie, aliceCookie, bobCookie;

before(async () => {
  t = await startTestServer();
  admin = t.addMember('Boss', 'admin');
  alice = t.addMember('Alice');
  bob = t.addMember('Bob');
  adminCookie = await t.login(admin);
  aliceCookie = await t.login(alice);
  bobCookie = await t.login(bob);
  await t.req('PATCH', '/api/admin/team', { cookie: adminCookie, body: { min_players: 2 } });
});
after(() => t.close());

const tokenOf = (link) => link.split('/p/')[1];

test('public link admin endpoints: anonymous 401, player 403', async () => {
  const calls = [
    ['GET', '/api/admin/public-link'],
    ['POST', '/api/admin/public-link', {}],
    ['PATCH', '/api/admin/public-link', { week: null }],
    ['DELETE', '/api/admin/public-link', {}],
  ];
  for (const [m, p, body] of calls) {
    assert.equal((await t.req(m, p, { body })).status, 401, `anonymous ${m} ${p}`);
    assert.equal((await t.req(m, p, { cookie: aliceCookie, body })).status, 403, `player ${m} ${p}`);
  }
  assert.equal(t.db.prepare('SELECT public_hash FROM team').get().public_hash, null);
});

test('public link is off until an admin creates it', async () => {
  const r = await t.req('GET', '/api/admin/public-link', { cookie: adminCookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.enabled, false);
  assert.equal(r.json.link, null);
  assert.equal((await t.req('GET', '/api/public/anything')).status, 404);
});

test('public page shows only times with enough players, no names or counts', async () => {
  const c = await t.req('POST', '/api/admin/public-link', { cookie: adminCookie, body: {} });
  assert.equal(c.status, 200);
  assert.ok(c.json.link.startsWith(`${t.baseUrl}/p/`));
  const token = tokenOf(c.json.link);
  // stored hashed + encrypted, never in plain text
  const row = t.db.prepare('SELECT public_hash, public_enc FROM team').get();
  assert.ok(row.public_hash && row.public_hash !== token);
  assert.ok(!row.public_enc.includes(token));
  // admin can see the same link again
  assert.equal((await t.req('GET', '/api/admin/public-link', { cookie: adminCookie })).json.link, c.json.link);

  // today: Alice + Bob at 20:00 (enough), only Alice at 21:00 (not enough)
  await t.req('PUT', '/api/my', { cookie: aliceCookie, body: { days: [{ date: t.today, available: ['20:00', '21:00'] }] } });
  await t.req('PUT', '/api/my', { cookie: bobCookie, body: { days: [{ date: t.today, available: ['20:00'] }] } });

  const r = await t.req('GET', `/api/public/${token}`); // no cookie
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  assert.equal(r.json.week_start, mondayOf(t.today));
  assert.equal(r.json.team.name, 'Our team');
  const day = r.json.days.find((d) => d.date === t.today);
  assert.deepEqual(day.times, ['20:00']);
  assert.ok(r.json.days.every((d) => (d.date < t.today) === d.past), 'past days are marked');
  assert.ok(r.json.days.filter((d) => d.past).every((d) => d.times.length === 0), 'past days have no times');
  for (const name of ['Alice', 'Bob', 'Boss']) assert.ok(!r.text.includes(name), `${name} leaked`);
  assert.ok(!/count|available|discord|answered/.test(r.text), 'only times are returned');

  // the HTML page is served for any token (it loads the data itself)
  const page = await t.req('GET', `/p/${token}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.ok(!page.text.includes('Alice'));
});

test('admin picks the week shown; past or invalid weeks are handled', async () => {
  const token = tokenOf((await t.req('GET', '/api/admin/public-link', { cookie: adminCookie })).json.link);
  const next = addDays(mondayOf(t.today), 7);
  const p = await t.req('PATCH', '/api/admin/public-link', { cookie: adminCookie, body: { week: next } });
  assert.equal(p.status, 200);
  assert.equal(p.json.week, next);
  const r = await t.req('GET', `/api/public/${token}`);
  assert.equal(r.json.week_start, next);
  assert.equal(r.json.week_end, addDays(next, 6));
  // not a Monday / not a date
  assert.equal((await t.req('PATCH', '/api/admin/public-link', { cookie: adminCookie, body: { week: addDays(next, 1) } })).status, 400);
  assert.equal((await t.req('PATCH', '/api/admin/public-link', { cookie: adminCookie, body: { week: 'soon' } })).status, 400);
  // a week that has passed falls back to this week
  await t.req('PATCH', '/api/admin/public-link', { cookie: adminCookie, body: { week: addDays(mondayOf(t.today), -14) } });
  assert.equal((await t.req('GET', `/api/public/${token}`)).json.week_start, mondayOf(t.today));
  // back to automatic
  assert.equal((await t.req('PATCH', '/api/admin/public-link', { cookie: adminCookie, body: { week: null } })).json.week, null);
});

test('a new link replaces the old one; turning it off stops it', async () => {
  const old = tokenOf((await t.req('GET', '/api/admin/public-link', { cookie: adminCookie })).json.link);
  const fresh = tokenOf((await t.req('POST', '/api/admin/public-link', { cookie: adminCookie, body: {} })).json.link);
  assert.notEqual(old, fresh);
  assert.equal((await t.req('GET', `/api/public/${old}`)).status, 404);
  assert.equal((await t.req('GET', `/api/public/${fresh}`)).status, 200);
  const off = await t.req('DELETE', '/api/admin/public-link', { cookie: adminCookie, body: {} });
  assert.equal(off.json.enabled, false);
  assert.equal((await t.req('GET', `/api/public/${fresh}`)).status, 404);
});

test('public token does not log in or open other endpoints', async () => {
  const token = tokenOf((await t.req('POST', '/api/admin/public-link', { cookie: adminCookie, body: {} })).json.link);
  assert.equal((await t.req('GET', `/l/${token}`)).headers.get('set-cookie'), null);
  assert.equal((await t.req('GET', '/api/v1/overview', { headers: { authorization: `Bearer ${token}` } })).status, 401);
  assert.equal((await t.req('GET', '/api/overview', { headers: { authorization: `Bearer ${token}` } })).status, 401);
});
