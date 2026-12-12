// Security & access-control tests. Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { addDays } from '../src/logic.js';

let t, admin, alice, bob, adminCookie, aliceCookie, bobCookie;

before(async () => {
  t = await startTestServer();
  admin = t.addMember('Boss', 'admin');
  alice = t.addMember('Alice');
  bob = t.addMember('Bob');
  adminCookie = await t.login(admin);
  aliceCookie = await t.login(alice);
  bobCookie = await t.login(bob);
});
after(() => t.close());

const future = () => addDays(t.today, 1);

// ---- renaming ----
test('members can rename themselves; admins can rename anyone', async () => {
  const dave = t.addMember('Dave');
  const daveCookie = await t.login(dave);
  const patchMe = (cookie, name) => t.req('PATCH', '/api/me', { cookie, body: { name } });
  assert.equal((await patchMe(undefined, 'X')).status, 401);
  const r = await patchMe(daveCookie, '  @Super-Seppo ');
  assert.equal(r.status, 200);
  assert.equal(r.json.member.name, 'Super-Seppo'); // leading @ dropped
  assert.equal(r.json.member.id, dave.id);
  assert.equal((await patchMe(daveCookie, 'alice')).status, 409); // taken (case-insensitive)
  assert.equal((await patchMe(daveCookie, 'x'.repeat(40))).status, 400);
  assert.equal((await patchMe(daveCookie, '@')).status, 400);
  assert.equal((await t.req('PATCH', '/api/me', { cookie: daveCookie, body: {} })).status, 400);
  // players cannot rename others
  assert.equal((await t.req('PATCH', `/api/admin/members/${bob.id}`, { cookie: daveCookie, body: { name: 'Hacked' } })).status, 403);
  // admin renames another player
  const a = await t.req('PATCH', `/api/admin/members/${dave.id}`, { cookie: adminCookie, body: { name: '@Ruutana' } });
  assert.equal(a.status, 200);
  assert.equal(a.json.member.name, 'Ruutana');
  assert.equal((await t.req('GET', '/api/me', { cookie: daveCookie })).json.member.name, 'Ruutana');
  assert.equal((await t.req('PATCH', `/api/admin/members/${dave.id}`, { cookie: adminCookie, body: { name: 'Bob' } })).status, 409);
});

test('Discord usernames: own via /api/me, anyone by admin, shown to readers', async () => {
  const erin = t.addMember('Erin');
  const erinCookie = await t.login(erin);
  const me = (cookie, body) => t.req('PATCH', '/api/me', { cookie, body });
  assert.equal((await me(undefined, { discord_username: 'x_x' })).status, 401);
  const r = await me(erinCookie, { discord_username: ' @_Mahboy ' });
  assert.equal(r.status, 200);
  assert.equal(r.json.member.discord_username, '_mahboy'); // @ dropped, lowercased
  assert.equal(r.json.member.name, 'Erin'); // name untouched
  assert.equal((await me(erinCookie, { discord_username: 'has space' })).status, 400);
  assert.equal((await me(erinCookie, { discord_username: 'a' })).status, 400);
  assert.equal((await me(erinCookie, { discord_username: 'a..b' })).status, 400);
  // players cannot set someone else's
  assert.equal((await t.req('PATCH', `/api/admin/members/${bob.id}`, { cookie: erinCookie, body: { discord_username: 'bobby' } })).status, 403);
  // taken by another member
  const a = await t.req('PATCH', `/api/admin/members/${bob.id}`, { cookie: adminCookie, body: { discord_username: 'bob.cs' } });
  assert.equal(a.status, 200);
  assert.equal(a.json.member.discord_username, 'bob.cs');
  assert.equal((await me(erinCookie, { discord_username: 'BOB.CS' })).status, 409);
  // a failed change saves nothing (name + taken username in one request)
  assert.equal((await me(erinCookie, { name: 'Erin2', discord_username: 'bob.cs' })).status, 409);
  assert.equal((await t.req('GET', '/api/me', { cookie: erinCookie })).json.member.name, 'Erin');
  // overview maps names to usernames
  const ov = await t.req('GET', '/api/overview', { cookie: aliceCookie });
  assert.equal(ov.json.discord_usernames.Erin, '_mahboy');
  assert.equal(ov.json.discord_usernames.Bob, 'bob.cs');
  // empty clears it
  assert.equal((await me(erinCookie, { discord_username: '' })).json.member.discord_username, null);
  assert.equal((await t.req('GET', '/api/v1/overview', { cookie: aliceCookie })).json.discord_usernames.Erin, undefined);
  await t.req('PATCH', `/api/admin/members/${bob.id}`, { cookie: adminCookie, body: { discord_username: null } });
});

// ---- authentication ----
test('API requires login', async () => {
  for (const p of ['/api/me', '/api/seasons', '/api/overview', '/api/my']) {
    assert.equal((await t.req('GET', p)).status, 401, p);
  }
  assert.equal((await t.req('PUT', '/api/my', { body: { days: [] } })).status, 401);
});

test('valid personal link logs in with a hardened cookie', async () => {
  const r = await t.req('GET', `/l/${alice.token}`);
  assert.equal(r.status, 302);
  const c = r.headers.get('set-cookie');
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Lax/);
  assert.equal(r.headers.get('location'), '/');
});

test('invalid or guessed link does not log in', async () => {
  const r = await t.req('GET', '/l/not-a-real-token');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('set-cookie'), null);
  assert.equal(r.headers.get('location'), '/?login=invalid');
});

test('forged / random session cookie is rejected', async () => {
  const r = await t.req('GET', '/api/me', { cookie: 'cs_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  assert.equal(r.status, 401);
});

test('tokens are stored hashed, never in plain text', () => {
  const rows = t.db.prepare('SELECT link_hash FROM members').all();
  for (const r of rows) assert.match(r.link_hash, /^[0-9a-f]{64}$/);
  const sessions = t.db.prepare('SELECT id_hash FROM sessions').all();
  for (const s of sessions) assert.match(s.id_hash, /^[0-9a-f]{64}$/);
  assert.ok(!rows.some((r) => r.link_hash === alice.token));
});

test('logout ends the session', async () => {
  const c = await t.login(alice);
  assert.equal((await t.req('POST', '/api/logout', { cookie: c, body: {} })).status, 200);
  assert.equal((await t.req('GET', '/api/me', { cookie: c })).status, 401);
});

// ---- authorization ----
test('player can edit own availability', async () => {
  const r = await t.req('PUT', '/api/my', { cookie: aliceCookie, body: { days: [{ date: future(), available: ['20:00', '20:30', '21:00'] }] } });
  assert.equal(r.status, 200, r.text);
  const my = await t.req('GET', '/api/my', { cookie: aliceCookie });
  assert.equal(my.json.days[future()]['20:00'], 'yes');
  assert.equal(my.json.days[future()]['17:00'], 'no');
});

test("player cannot edit or read another player's availability", async () => {
  const w = await t.req('PUT', '/api/my', { cookie: aliceCookie, body: { member_id: bob.id, days: [{ date: future(), available: [] }] } });
  assert.equal(w.status, 403);
  const r = await t.req('GET', `/api/my?member_id=${bob.id}`, { cookie: aliceCookie });
  assert.equal(r.status, 403);
});

test('admin can edit a player on their behalf', async () => {
  const r = await t.req('PUT', '/api/my', { cookie: adminCookie, body: { member_id: bob.id, days: [{ date: future(), available: ['21:00'] }] } });
  assert.equal(r.status, 200, r.text);
});

test('away days: own only, note optional and private, admin can mark others', async () => {
  const gina = t.addMember('Gina');
  const ginaCookie = await t.login(gina);
  const day = addDays(t.today, 5);
  const put = (cookie, d, extra = {}) => t.req('PUT', '/api/my', { cookie, body: { ...extra, days: [{ date: day, ...d }] } });
  // anonymous
  assert.equal((await t.req('PUT', '/api/my', { body: { days: [{ date: day, away: true }] } })).status, 401);
  // without a note
  assert.equal((await put(ginaCookie, { available: ['20:00'] })).status, 200);
  assert.equal((await put(ginaCookie, { away: true })).status, 200);
  let my = (await t.req('GET', '/api/my', { cookie: ginaCookie })).json;
  assert.deepEqual(my.away[day], { note: null });
  assert.equal(my.days[day], undefined); // marking away cleared the start times
  // blank note = no note
  await put(ginaCookie, { away: true, note: '   ' });
  assert.equal((await t.req('GET', '/api/my', { cookie: ginaCookie })).json.away[day].note, null);
  // with a note
  assert.equal((await put(ginaCookie, { away: true, note: '  wedding\n trip ' })).status, 200);
  assert.equal((await t.req('GET', '/api/my', { cookie: ginaCookie })).json.away[day].note, 'wedding trip');
  // teammates and bots see the name, never the note
  const ov = await t.req('GET', `/api/overview?from=${day}&to=${day}`, { cookie: aliceCookie });
  assert.deepEqual(ov.json.days[0].away, ['Gina']);
  assert.ok(ov.json.days[0].answered.includes('Gina'));
  assert.ok(!ov.json.days[0].not_answered.includes('Gina'));
  assert.ok(!ov.text.includes('wedding'));
  assert.ok(!(await t.req('GET', `/api/v1/overview?from=${day}&to=${day}`, { cookie: aliceCookie })).text.includes('wedding'));
  // another player can't read or set it
  assert.equal((await t.req('GET', `/api/my?member_id=${gina.id}`, { cookie: aliceCookie })).status, 403);
  assert.equal((await put(aliceCookie, { away: true }, { member_id: gina.id })).status, 403);
  // admin can read the note and edit on their behalf
  assert.equal((await t.req('GET', `/api/my?member_id=${gina.id}`, { cookie: adminCookie })).json.away[day].note, 'wedding trip');
  assert.equal((await put(adminCookie, { away: true, note: 'told me on Discord' }, { member_id: gina.id })).status, 200);
  // choosing start times again clears away
  assert.equal((await put(ginaCookie, { available: ['21:00'] })).status, 200);
  my = (await t.req('GET', '/api/my', { cookie: ginaCookie })).json;
  assert.equal(my.away[day], undefined);
  assert.equal(my.days[day]['21:00'], 'yes');
  // clearing the day clears away too
  await put(ginaCookie, { away: true });
  await put(ginaCookie, { available: null });
  assert.equal((await t.req('GET', '/api/my', { cookie: ginaCookie })).json.away[day], undefined);
  // validation
  assert.equal((await put(ginaCookie, { away: false })).status, 400);
  assert.equal((await put(ginaCookie, { away: true, available: [] })).status, 400);
  assert.equal((await put(ginaCookie, { away: true, note: 'x'.repeat(81) })).status, 400);
  assert.equal((await put(ginaCookie, { away: true, note: 5 })).status, 400);
  assert.equal((await put(ginaCookie, { available: [], note: 'x' })).status, 400);
  // past days: players no, admins yes
  const past = addDays(t.today, -1);
  assert.equal((await t.req('PUT', '/api/my', { cookie: ginaCookie, body: { days: [{ date: past, away: true }] } })).status, 403);
  assert.equal((await t.req('PUT', '/api/my', { cookie: adminCookie, body: { member_id: gina.id, days: [{ date: past, away: true }] } })).status, 200);
  t.db.prepare('UPDATE members SET active = 0 WHERE id = ?').run(gina.id);
});

test('players cannot change past days, admins can', async () => {
  const past = addDays(t.today, -1);
  assert.equal((await t.req('PUT', '/api/my', { cookie: aliceCookie, body: { days: [{ date: past, available: [] }] } })).status, 403);
  assert.equal((await t.req('PUT', '/api/my', { cookie: adminCookie, body: { days: [{ date: past, available: [] }] } })).status, 200);
});

test('every admin endpoint is forbidden for players', async () => {
  const calls = [
    ['GET', '/api/admin/members'],
    ['POST', '/api/admin/members', { name: 'Evil' }],
    ['PATCH', `/api/admin/members/${alice.id}`, { role: 'admin' }],
    ['POST', `/api/admin/members/${bob.id}/link`, {}],
    ['DELETE', `/api/admin/members/${bob.id}`, {}],
    ['POST', '/api/admin/seasons', { name: 'X', start_date: '2030-01-01', end_date: '2030-02-01' }],
    ['PATCH', '/api/admin/seasons/1', { name: 'X' }],
    ['DELETE', '/api/admin/seasons/1', {}],
    ['PATCH', '/api/admin/team', { min_players: 1 }],
    ['GET', '/api/admin/api-keys'],
    ['POST', '/api/admin/api-keys', { name: 'k' }],
    ['DELETE', '/api/admin/api-keys/1', {}],
  ];
  for (const [m, p, body] of calls) {
    const r = await t.req(m, p, { cookie: aliceCookie, body });
    assert.equal(r.status, 403, `${m} ${p} returned ${r.status}`);
    const anon = await t.req(m, p, { body });
    assert.equal(anon.status, 401, `anonymous ${m} ${p} returned ${anon.status}`);
  }
  // and nothing changed
  assert.equal(t.db.prepare("SELECT role FROM members WHERE id = ?").get(alice.id).role, 'player');
});

test('deactivated member is logged out and link stops working', async () => {
  const carl = t.addMember('Carl');
  const c = await t.login(carl);
  assert.equal((await t.req('PATCH', `/api/admin/members/${carl.id}`, { cookie: adminCookie, body: { active: false } })).status, 200);
  assert.equal((await t.req('GET', '/api/me', { cookie: c })).status, 401);
  assert.equal((await t.req('GET', `/l/${carl.token}`)).headers.get('set-cookie'), null);
});

test('rotating a link invalidates old link and old sessions', async () => {
  const dan = t.addMember('Dan');
  const c = await t.login(dan);
  const r = await t.req('POST', `/api/admin/members/${dan.id}/link`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 200);
  assert.equal((await t.req('GET', '/api/me', { cookie: c })).status, 401);
  assert.equal((await t.req('GET', `/l/${dan.token}`)).headers.get('set-cookie'), null);
  const newToken = r.json.link.split('/l/')[1];
  assert.equal((await t.req('GET', `/l/${newToken}`)).status, 302);
});

test('the last admin cannot be removed or demoted', async () => {
  assert.equal((await t.req('PATCH', `/api/admin/members/${admin.id}`, { cookie: adminCookie, body: { role: 'player' } })).status, 409);
  assert.equal((await t.req('PATCH', `/api/admin/members/${admin.id}`, { cookie: adminCookie, body: { active: false } })).status, 409);
  assert.equal((await t.req('DELETE', `/api/admin/members/${admin.id}`, { cookie: adminCookie, body: {} })).status, 409);
});

// ---- API keys (bots / AI) ----
test('API key gives read-only access to /api/v1 only', async () => {
  const k = await t.req('POST', '/api/admin/api-keys', { cookie: adminCookie, body: { name: 'bot' } });
  const key = k.json.key;
  const auth = { authorization: `Bearer ${key}` };
  assert.equal((await t.req('GET', '/api/v1/overview', { headers: auth })).status, 200);
  const rem = await t.req('GET', '/api/v1/reminders', { headers: auth });
  assert.equal(rem.status, 200);
  assert.ok(rem.json.members_missing_days);
  // key must not work on member or admin endpoints
  assert.equal((await t.req('GET', '/api/admin/members', { headers: auth })).status, 401);
  assert.equal((await t.req('PUT', '/api/my', { headers: auth, body: { days: [{ date: future(), available: [] }] } })).status, 401);
  // wrong key
  assert.equal((await t.req('GET', '/api/v1/overview', { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await t.req('GET', '/api/v1/overview')).status, 401);
  // stored hashed
  assert.ok(!t.db.prepare('SELECT 1 FROM api_keys WHERE key_hash = ?').get(key));
});

// ---- CSRF / request hardening ----
test('cross-origin state change is blocked', async () => {
  const r = await t.req('PUT', '/api/my', {
    cookie: aliceCookie,
    headers: { origin: 'https://evil.example' },
    body: { days: [{ date: future(), available: [] }] },
  });
  assert.equal(r.status, 403);
});

test('form-encoded (non-JSON) state change is rejected', async () => {
  const r = await t.req('PUT', '/api/my', {
    cookie: aliceCookie,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    raw: 'days=1',
  });
  assert.equal(r.status, 415);
});

test('oversized and malformed bodies are rejected', async () => {
  const big = await t.req('PUT', '/api/my', { cookie: aliceCookie, headers: { 'content-type': 'application/json' }, raw: '{"x":"' + 'a'.repeat(70000) + '"}' });
  assert.equal(big.status, 413);
  const bad = await t.req('PUT', '/api/my', { cookie: aliceCookie, headers: { 'content-type': 'application/json' }, raw: '{not json' });
  assert.equal(bad.status, 400);
});

test('input validation: bad dates, times, names', async () => {
  const put = (days) => t.req('PUT', '/api/my', { cookie: aliceCookie, body: { days } });
  assert.equal((await put([{ date: '2026-02-30', available: [] }])).status, 400);
  assert.equal((await put([{ date: future(), available: ['25:00'] }])).status, 400);
  assert.equal((await put([{ date: future(), available: ['16:45'] }])).status, 400); // not a season slot
  assert.equal((await put([{ date: '2099-01-01', available: [] }])).status, 400); // outside season
  assert.equal((await put(Array(40).fill({ date: future(), available: [] }))).status, 400);
  const long = await t.req('POST', '/api/admin/members', { cookie: adminCookie, body: { name: 'x'.repeat(50) } });
  assert.equal(long.status, 400);
});

test('SQL injection attempts are treated as plain data', async () => {
  const name = "Robert'); DROP TABLE members;--";
  const r = await t.req('POST', '/api/admin/members', { cookie: adminCookie, body: { name } });
  assert.equal(r.status, 200);
  assert.ok(t.db.prepare('SELECT COUNT(*) n FROM members').get().n > 0);
  const ov = await t.req('GET', "/api/overview?from=2026-01-01' OR 1=1--", { cookie: aliceCookie });
  assert.equal(ov.status, 400);
});

test('static files cannot be escaped with path traversal', async () => {
  for (const p of ['/../package.json', '/%2e%2e/src/app.js', '/public/../src/db.js', '/data/calendar.db']) {
    const r = await t.req('GET', p);
    assert.notEqual(r.status, 200, p);
    assert.ok(!r.text.includes('DatabaseSync'), p);
  }
});

test('security headers are set', async () => {
  const r = await t.req('GET', '/');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

// ---- match requests (0016) ----
test('match request admin endpoints: anonymous 401, player 403, admin ok', async () => {
  const booking = { team_name: 'X', date: future(), time: '20:15' };
  for (const [m, p, body] of [['GET', '/api/admin/requests'], ['POST', '/api/admin/requests', booking], ['PATCH', '/api/admin/requests/1', { status: 'declined' }]]) {
    assert.equal((await t.req(m, p, { body })).status, 401, `anonymous ${m} ${p}`);
    assert.equal((await t.req(m, p, { cookie: aliceCookie, body })).status, 403, `player ${m} ${p}`);
  }
  assert.equal((await t.req('GET', '/api/admin/requests', { cookie: adminCookie })).status, 200);
  assert.equal((await t.req('PATCH', '/api/admin/requests/999', { cookie: adminCookie, body: { status: 'declined' } })).status, 404);
  // sending a request needs a valid public link
  const send = await t.req('POST', '/api/public/not-a-token/requests', { body: { team_name: 'X', note: 'hi' } });
  assert.equal(send.status, 404);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM match_requests').get().n, 0);
});

test('errors do not leak internals', async () => {
  const r = await t.req('GET', '/api/nope', { cookie: aliceCookie });
  assert.equal(r.status, 404);
  assert.ok(!/at .*\.js/.test(r.text));
});

test('login link brute force is rate limited', async () => {
  const s = await startTestServer({ loginRateMax: 5 });
  try {
    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await s.req('GET', `/l/guess${i}`)).status);
    assert.ok(codes.includes(429), codes.join(','));
  } finally {
    await s.close();
  }
});

test('HEAD requests are answered like GET, without a body (uptime monitors)', async () => {
  for (const p of ['/', '/healthz', '/app.js']) {
    const r = await t.req('HEAD', p);
    assert.equal(r.status, 200, p);
    assert.equal(r.text, '', p);
  }
  assert.equal((await t.req('HEAD', '/api/me')).status, 401);
  assert.equal((await t.req('HEAD', '/api/me', { cookie: aliceCookie })).status, 200);
});
