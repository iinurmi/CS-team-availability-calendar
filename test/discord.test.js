// "Log in with Discord": security tests against a fake Discord server (never the real one).
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { startTestServer } from './helpers.js';

const CLIENT_ID = 'test-client-id';
const CLIENT_SECRET = 'test-client-secret';

// ---------- fake Discord ----------
// codes: code -> { user, challenge }. A code works once, only with the right secret and PKCE verifier.
const codes = new Map();
let fake, fakeUrl;
async function startFakeDiscord() {
  const tokens = new Map();
  fake = http.createServer(async (req, res) => {
    const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'POST' && req.url === '/oauth2/token') {
      let body = '';
      for await (const c of req) body += c;
      const p = new URLSearchParams(body);
      const expectedAuth = 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
      const entry = codes.get(p.get('code'));
      codes.delete(p.get('code'));
      const pkceOk = entry && crypto.createHash('sha256').update(p.get('code_verifier') || '').digest('base64url') === entry.challenge;
      if (req.headers.authorization !== expectedAuth || !entry || !pkceOk) return send(400, { error: 'invalid_grant' });
      const token = crypto.randomBytes(16).toString('hex');
      tokens.set(token, entry.user);
      return send(200, { access_token: token, token_type: 'Bearer' });
    }
    if (req.method === 'GET' && req.url === '/users/@me') {
      const user = tokens.get(String(req.headers.authorization || '').replace('Bearer ', ''));
      return user ? send(200, user) : send(401, { message: '401: Unauthorized' });
    }
    send(404, {});
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}`;
}

let t, off, player, admin, other;
before(async () => {
  await startFakeDiscord();
  t = await startTestServer({
    config: {
      discordClientId: CLIENT_ID,
      discordClientSecret: CLIENT_SECRET,
      discordApiBase: fakeUrl,
      discordAuthorizeUrl: 'https://discord.example/oauth2/authorize',
    },
  });
  off = await startTestServer(); // Discord login not configured
  player = t.addMember('Pelaaja');
  admin = t.addMember('Boss', 'admin');
  other = t.addMember('Toinen');
});
after(async () => {
  await t.close();
  await off.close();
  await new Promise((r) => fake.close(r));
});

const cookieOf = (r, name) => (r.headers.getSetCookie().find((c) => c.startsWith(name + '=')) || '').split(';')[0];

/** Step 1 at our server. Returns { state, stateCookie, location }. */
async function start(mode, sessionCookie) {
  const r = await t.req('GET', `/auth/discord/start?mode=${mode}`, { cookie: sessionCookie });
  assert.equal(r.status, 302, r.text);
  const location = new URL(r.headers.get('location'));
  return { state: location.searchParams.get('state'), stateCookie: cookieOf(r, 'cs_discord_state'), location };
}
/** Pretend the player approved on Discord: register a one-time code for this Discord user. */
function approve(location, user) {
  const code = crypto.randomBytes(8).toString('hex');
  codes.set(code, { user, challenge: location.searchParams.get('code_challenge') });
  return code;
}
const callback = (query, cookie) => t.req('GET', `/auth/discord/callback?${new URLSearchParams(query)}`, { cookie });
const join = (...c) => c.filter(Boolean).join('; ');

async function connect(member, user) {
  const session = await t.login(member);
  const s = await start('connect', session);
  const code = approve(s.location, user);
  return callback({ code, state: s.state }, join(session, s.stateCookie));
}
async function discordLogin(user) {
  const s = await start('login');
  const code = approve(s.location, user);
  return callback({ code, state: s.state }, s.stateCookie);
}

test('Discord login is off (404, no button) unless both settings are set', async () => {
  assert.deepEqual((await off.req('GET', '/api/auth/options')).json, { discord: false });
  assert.equal((await off.req('GET', '/auth/discord/start?mode=login')).status, 404);
  assert.equal((await off.req('GET', '/auth/discord/callback?code=x&state=y')).status, 404);
  assert.deepEqual((await t.req('GET', '/api/auth/options')).json, { discord: true });
});

test('start sends the browser to Discord with state, PKCE, identify scope and the right return address', async () => {
  const { location, state, stateCookie } = await start('login');
  assert.equal(location.origin + location.pathname, 'https://discord.example/oauth2/authorize');
  const p = location.searchParams;
  assert.equal(p.get('client_id'), CLIENT_ID);
  assert.equal(p.get('scope'), 'identify', 'never ask for email, servers or messages');
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.ok(p.get('code_challenge'));
  assert.equal(p.get('redirect_uri'), `${t.baseUrl}/auth/discord/callback`);
  assert.ok(state && state.length >= 40);
  assert.equal(stateCookie, `cs_discord_state=${state}`);
  assert.ok(!location.href.includes(CLIENT_SECRET), 'the secret never goes to the browser');
});

test('connecting requires being logged in (401)', async () => {
  assert.equal((await t.req('GET', '/auth/discord/start?mode=connect')).status, 401);
});

test('a player connects Discord, then logs in with it; username is synced', async () => {
  const r = await connect(player, { id: '111111111111', username: 'pelaaja_1' });
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /\?discord=connected$/);
  const row = t.db.prepare('SELECT discord_id, discord_username FROM members WHERE id = ?').get(player.id);
  assert.equal(row.discord_id, '111111111111');
  assert.equal(row.discord_username, 'pelaaja_1');

  const l = await discordLogin({ id: '111111111111', username: 'pelaaja_1' });
  assert.equal(l.status, 302);
  const session = cookieOf(l, 'cs_session');
  assert.ok(session, 'a session cookie is set');
  const me = await t.req('GET', '/api/me', { cookie: session });
  assert.equal(me.json.member.name, 'Pelaaja');
  assert.deepEqual(me.json.discord, { enabled: true, connected: true });
});

test('an unknown Discord account never logs in and never creates a member', async () => {
  const before = t.db.prepare('SELECT COUNT(*) n FROM members').get().n;
  const r = await discordLogin({ id: '999999999999', username: 'stranger' });
  assert.match(r.headers.get('location'), /\?login=discord-unknown$/);
  assert.equal(cookieOf(r, 'cs_session'), '');
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM members').get().n, before);
});

test('wrong, missing or reused state is rejected (no login)', async () => {
  t.db.prepare("UPDATE members SET discord_id = '222222222222' WHERE id = ?").run(other.id);
  const user = { id: '222222222222', username: 'toinen' };

  // missing state cookie: someone else's login link opened in this browser (login CSRF)
  const a = await start('login');
  let r = await callback({ code: approve(a.location, user), state: a.state });
  assert.match(r.headers.get('location'), /login=discord-failed/);
  assert.equal(cookieOf(r, 'cs_session'), '');

  // state that we never issued
  r = await callback({ code: 'x', state: 'made-up-state' }, 'cs_discord_state=made-up-state');
  assert.match(r.headers.get('location'), /login=discord-failed/);

  // cookie from one attempt, state from another
  const b = await start('login');
  const c = await start('login');
  r = await callback({ code: approve(c.location, user), state: c.state }, b.stateCookie);
  assert.equal(cookieOf(r, 'cs_session'), '');

  // a state works only once
  const d = await start('login');
  r = await callback({ code: approve(d.location, user), state: d.state }, d.stateCookie);
  assert.ok(cookieOf(r, 'cs_session'), 'first use works');
  r = await callback({ code: approve(d.location, user), state: d.state }, d.stateCookie);
  assert.equal(cookieOf(r, 'cs_session'), '', 'second use is rejected');
});

test('a code Discord does not accept (wrong PKCE / made-up) does not log in', async () => {
  const s = await start('login');
  const r = await callback({ code: 'not-a-real-code', state: s.state }, s.stateCookie);
  assert.match(r.headers.get('location'), /login=discord-failed/);
  assert.equal(cookieOf(r, 'cs_session'), '');
});

test('cancelling on Discord just returns to the app', async () => {
  const s = await start('login');
  const r = await callback({ error: 'access_denied', state: s.state }, s.stateCookie);
  assert.match(r.headers.get('location'), /login=discord-cancelled/);
});

test('a Discord account already connected to someone else cannot be connected again (taken)', async () => {
  const r = await connect(admin, { id: '111111111111', username: 'pelaaja_1' });
  assert.match(r.headers.get('location'), /\?discord=taken$/);
  assert.equal(t.db.prepare('SELECT discord_id FROM members WHERE id = ?').get(admin.id).discord_id, null);
});

test('connect must finish as the same member who started it', async () => {
  const s1 = await t.login(admin);
  const s = await start('connect', s1);
  const s2 = await t.login(other);
  const r = await callback({ code: approve(s.location, { id: '333333333333', username: 'x_x' }), state: s.state }, join(s2, s.stateCookie));
  assert.match(r.headers.get('location'), /\?discord=failed$/);
  assert.equal(t.db.prepare("SELECT COUNT(*) n FROM members WHERE discord_id = '333333333333'").get().n, 0);
});

test('a deactivated member cannot log in with Discord', async () => {
  t.db.prepare('UPDATE members SET active = 0 WHERE id = ?').run(other.id);
  const r = await discordLogin({ id: '222222222222', username: 'toinen' });
  assert.match(r.headers.get('location'), /login=discord-unknown/);
  assert.equal(cookieOf(r, 'cs_session'), '');
  t.db.prepare('UPDATE members SET active = 1 WHERE id = ?').run(other.id);
});

test('disconnect: own account (member), anyone (admin only); anonymous 401, player 403', async () => {
  // anonymous
  assert.equal((await t.req('DELETE', '/api/me/discord', { body: {} })).status, 401);
  assert.equal((await t.req('DELETE', `/api/admin/members/${other.id}/discord`, { body: {} })).status, 401);
  // a player cannot disconnect someone else
  const ps = await t.login(player);
  assert.equal((await t.req('DELETE', `/api/admin/members/${other.id}/discord`, { cookie: ps, body: {} })).status, 403);
  assert.equal(t.db.prepare('SELECT discord_id FROM members WHERE id = ?').get(other.id).discord_id, '222222222222');
  // admin disconnects someone else
  const as = await t.login(admin);
  assert.equal((await t.req('DELETE', `/api/admin/members/${other.id}/discord`, { cookie: as, body: {} })).status, 200);
  assert.equal(t.db.prepare('SELECT discord_id FROM members WHERE id = ?').get(other.id).discord_id, null);
  assert.equal((await t.req('DELETE', '/api/admin/members/99999/discord', { cookie: as, body: {} })).status, 404);
  // admin list shows who has Discord connected, but never the Discord ID itself
  const list = await t.req('GET', '/api/admin/members', { cookie: as });
  assert.equal(list.json.members.find((m) => m.id === player.id).discord_connected, 1);
  assert.ok(!list.text.includes('111111111111'));
  // player disconnects themself; Discord login then stops working, the link still works
  assert.equal((await t.req('DELETE', '/api/me/discord', { cookie: ps, body: {} })).status, 200);
  const r = await discordLogin({ id: '111111111111', username: 'pelaaja_1' });
  assert.match(r.headers.get('location'), /login=discord-unknown/);
  assert.ok(await t.login(player));
});

// ---------- one-time Discord invites ----------
const makeInvite = async (cookie, id) => t.req('POST', `/api/admin/members/${id}/invite`, { cookie, body: {} });
const inviteToken = (r) => new URL(r.json.invite).pathname.split('/').pop();
/** Open the invite and pretend the person approved on Discord as `user`. */
async function useInvite(token, user, { cancel = false } = {}) {
  const r = await t.req('GET', `/i/${token}`);
  if (r.status !== 302 || !r.headers.get('location').startsWith('https://discord.example/')) return r;
  const location = new URL(r.headers.get('location'));
  const state = location.searchParams.get('state');
  const query = cancel ? { error: 'access_denied', state } : { code: approve(location, user), state };
  return callback(query, cookieOf(r, 'cs_discord_state'));
}

test('invites: anonymous 401, player 403, unknown member 404, Discord off 409', async () => {
  assert.equal((await t.req('POST', `/api/admin/members/${other.id}/invite`, { body: {} })).status, 401);
  assert.equal((await makeInvite(await t.login(player), other.id)).status, 403);
  const as = await t.login(admin);
  assert.equal((await makeInvite(as, 99999)).status, 404);
  const offAdmin = off.addMember('OffBoss', 'admin');
  const offTarget = off.addMember('OffPlayer');
  const r = await off.req('POST', `/api/admin/members/${offTarget.id}/invite`, { cookie: await off.login(offAdmin), body: {} });
  assert.equal(r.status, 409);
  // with Discord off, the invite page just says the invite is not valid
  assert.match((await off.req('GET', '/i/anything')).headers.get('location'), /login=invite-invalid/);
});

test('invite: the person connects Discord, is logged in, and can then use Log in with Discord', async () => {
  const newbie = t.addMember('Uusi');
  const r = await makeInvite(await t.login(admin), newbie.id);
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.invite, new RegExp(`^${t.baseUrl}/i/[A-Za-z0-9_-]{40,}$`));
  const days = (Date.parse(r.json.invite_expires) - Date.now()) / 86400000;
  assert.ok(days > 6.9 && days <= 7, 'expires in 7 days');
  const stored = t.db.prepare('SELECT invite_hash FROM members WHERE id = ?').get(newbie.id).invite_hash;
  assert.notEqual(stored, inviteToken(r), 'only a hash is stored');

  const done = await useInvite(inviteToken(r), { id: '444444444444', username: 'uusi_pelaaja' });
  assert.match(done.headers.get('location'), /\?discord=connected$/);
  const session = cookieOf(done, 'cs_session');
  assert.ok(session, 'logged in straight away');
  assert.equal((await t.req('GET', '/api/me', { cookie: session })).json.member.name, 'Uusi');
  const row = t.db.prepare('SELECT discord_id, discord_username, invite_hash FROM members WHERE id = ?').get(newbie.id);
  assert.deepEqual({ ...row }, { discord_id: '444444444444', discord_username: 'uusi_pelaaja', invite_hash: null });

  // works only once
  const again = await t.req('GET', `/i/${inviteToken(r)}`);
  assert.match(again.headers.get('location'), /login=invite-invalid/);
  // ...and from now on Discord login works
  assert.ok(cookieOf(await discordLogin({ id: '444444444444', username: 'uusi_pelaaja' }), 'cs_session'));
});

test('invite: opening it (or a link preview) or cancelling on Discord does not use it up', async () => {
  const m = t.addMember('Esikatselu');
  const r = await makeInvite(await t.login(admin), m.id);
  await t.req('GET', `/i/${inviteToken(r)}`); // e.g. WhatsApp link preview
  const cancelled = await useInvite(inviteToken(r), null, { cancel: true });
  assert.match(cancelled.headers.get('location'), /login=invite-cancelled/);
  assert.equal(cookieOf(cancelled, 'cs_session'), '');
  const done = await useInvite(inviteToken(r), { id: '555555555555', username: 'esikatselu' });
  assert.ok(cookieOf(done, 'cs_session'), 'still works after preview and cancel');
});

test('invite: expired, replaced, made-up, or for a deactivated member does not log in', async () => {
  const m = t.addMember('Vanha');
  const as = await t.login(admin);
  const user = { id: '666666666666', username: 'vanha' };

  const first = await makeInvite(as, m.id);
  const second = await makeInvite(as, m.id); // a new invite replaces the old one
  assert.match((await useInvite(inviteToken(first), user)).headers.get('location'), /login=invite-invalid/);

  t.db.prepare('UPDATE members SET invite_expires = ? WHERE id = ?').run(Date.now() - 1000, m.id);
  assert.match((await useInvite(inviteToken(second), user)).headers.get('location'), /login=invite-invalid/);

  assert.match((await t.req('GET', '/i/made-up-token')).headers.get('location'), /login=invite-invalid/);

  const third = await makeInvite(as, m.id);
  t.db.prepare('UPDATE members SET active = 0 WHERE id = ?').run(m.id);
  const r = await useInvite(inviteToken(third), user);
  assert.match(r.headers.get('location'), /login=invite-invalid/);
  assert.equal(cookieOf(r, 'cs_session'), '');
  assert.equal((await makeInvite(as, m.id)).status, 409, 'no invites for deactivated members');
  t.db.prepare('UPDATE members SET active = 1 WHERE id = ?').run(m.id);
  assert.equal(t.db.prepare('SELECT discord_id FROM members WHERE id = ?').get(m.id).discord_id, null);
});

test('invite: replacing it while the person is on Discord makes the old one stop working', async () => {
  const m = t.addMember('Kesken');
  const as = await t.login(admin);
  const r = await makeInvite(as, m.id);
  const opened = await t.req('GET', `/i/${inviteToken(r)}`);
  const location = new URL(opened.headers.get('location'));
  await makeInvite(as, m.id); // admin replaces the invite meanwhile
  const done = await callback(
    { code: approve(location, { id: '777777777777', username: 'kesken' }), state: location.searchParams.get('state') },
    cookieOf(opened, 'cs_discord_state'),
  );
  assert.match(done.headers.get('location'), /login=invite-invalid/);
  assert.equal(cookieOf(done, 'cs_session'), '');
});

test('invite: a Discord account already used by another member is refused', async () => {
  const m = t.addMember('Kopio');
  const r = await makeInvite(await t.login(admin), m.id);
  const done = await useInvite(inviteToken(r), { id: '444444444444', username: 'uusi_pelaaja' }); // belongs to "Uusi"
  assert.match(done.headers.get('location'), /login=discord-taken/);
  assert.equal(cookieOf(done, 'cs_session'), '');
  assert.ok(t.db.prepare('SELECT invite_hash FROM members WHERE id = ?').get(m.id).invite_hash, 'invite not used up');
});

test('new member: admin gets a Discord invite as well as the backup link; list shows open invites', async () => {
  const as = await t.login(admin);
  const r = await t.req('POST', '/api/admin/members', { cookie: as, body: { name: 'Tulokas' } });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.link && r.json.invite && r.json.invite_expires);
  const list = await t.req('GET', '/api/admin/members', { cookie: as });
  assert.equal(list.json.discord_login, true);
  const row = list.json.members.find((m) => m.name === 'Tulokas');
  assert.equal(row.invite_expires, r.json.invite_expires);
  assert.ok(!list.text.includes(inviteToken(r)), 'the invite itself is never listed again');
  assert.ok(!('invite_hash' in row));
  // with Discord off, adding a member gives only the link
  const offAdmin = off.addMember('OffBoss2', 'admin');
  const o = await off.req('POST', '/api/admin/members', { cookie: await off.login(offAdmin), body: { name: 'OffNew' } });
  assert.ok(o.json.link && !o.json.invite);
});
