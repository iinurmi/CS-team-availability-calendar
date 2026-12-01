// Choosing the active season (instead of deleting seasons to switch).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { addDays } from '../src/logic.js';

let t, admin, playerCookie, current, next;

before(async () => {
  t = await startTestServer();
  admin = await t.login(t.addMember('Boss', 'admin'));
  playerCookie = await t.login(t.addMember('Pat'));
  current = t.db.prepare('SELECT id FROM seasons').get().id; // the helper's season, running today
  const start = addDays(t.seasonStart, 150);
  const r = await t.req('POST', '/api/admin/seasons', { cookie: admin, body: { name: 'Next', start_date: start, end_date: addDays(start, 90) } });
  next = r.json.season.id;
});
after(() => t.close());

const seasons = (cookie = playerCookie) => t.req('GET', '/api/seasons', { cookie }).then((r) => r.json);
const setActive = (id, cookie = admin) => t.req('PATCH', '/api/admin/team', { cookie, body: { active_season_id: id } });

test('by default the season running today is shown (automatic)', async () => {
  const s = await seasons();
  assert.equal(s.current_id, current);
  assert.equal(s.active_season_id, null);
});

test('an admin can make another season active; everyone and bots follow it', async () => {
  assert.equal((await setActive(next)).status, 200);
  const s = await seasons();
  assert.equal(s.current_id, next);
  assert.equal(s.active_season_id, next);
  assert.equal((await t.req('GET', '/api/overview', { cookie: playerCookie })).json.season.id, next);
  const key = (await t.req('POST', '/api/admin/api-keys', { cookie: admin, body: { name: 'bot' } })).json.key;
  const v1 = await t.req('GET', '/api/v1/overview', { headers: { authorization: `Bearer ${key}` } });
  assert.equal(v1.json.season.id, next);
});

test('back to automatic with null', async () => {
  await setActive(next);
  assert.equal((await setActive(null)).status, 200);
  assert.equal((await seasons()).current_id, current);
});

test('invalid values are rejected; players cannot change it', async () => {
  for (const bad of [999999, 'abc', 1.5, true]) assert.equal((await setActive(bad)).status, 400, String(bad));
  assert.equal((await setActive(next, playerCookie)).status, 403);
  assert.equal((await seasons()).current_id, current);
});

test('deleting the active season falls back to automatic', async () => {
  const start = addDays(t.seasonStart, 400);
  const temp = (await t.req('POST', '/api/admin/seasons', { cookie: admin, body: { name: 'Temp', start_date: start, end_date: addDays(start, 10) } })).json.season.id;
  await setActive(temp);
  assert.equal((await seasons()).current_id, temp);
  assert.equal((await t.req('DELETE', `/api/admin/seasons/${temp}`, { cookie: admin, body: {} })).status, 200);
  const s = await seasons();
  assert.equal(s.active_season_id, null);
  assert.equal(s.current_id, current);
});
