// HTTP application: routing, auth, authorization and JSON API.
// No framework on purpose: small attack surface, nothing to update, easy to read.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tx } from './db.js';
import { decryptToken, encryptToken } from './linkcrypto.js';
import {
  DUMMY_HASH, SESSION_COOKIE, SESSION_DAYS, hash, newToken, normalizePassword, parseCookies, pkceChallenge, rateLimiter,
  sessionCookie, verifyPassword,
} from './auth.js';
import {
  HttpError, bad, addDays, buildOverview, cleanAwayNote, cleanMatchRequest, cleanDiscordUsername, cleanMemberName, cleanName, isDate, isTime, isValidTimezone,
  isoWeekday, publicDays, publicWeekStart, seasonRow, todayIn, validateSeason,
} from './logic.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
// Whitelist of static files: no path traversal possible.
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/public.js': ['public.js', 'text/javascript; charset=utf-8'],
};

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer', // personal links must never leak via Referer
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

const MAX_BODY = 64 * 1024;

export function createApp({ db, config }) {
  const baseUrl = (config.baseUrl || `http://localhost:${config.port || 3000}`).replace(/\/$/, '');
  const expectedOrigin = new URL(baseUrl).origin;
  // The app can live at the root (https://cal.example.fi) or under a path (https://example.fi/cs-kalenteri).
  // The path comes from BASE_URL; all routes below are written without it.
  const basePath = new URL(baseUrl).pathname.replace(/\/+$/, '');
  const home = basePath + '/';
  const cookiePath = basePath || '/';
  const secureCookies = config.cookieSecure ?? baseUrl.startsWith('https://');
  const loginLimiter = rateLimiter({ windowMs: 15 * 60 * 1000, max: config.loginRateMax ?? 20 });
  const apiKeyLimiter = rateLimiter({ windowMs: 15 * 60 * 1000, max: config.apiKeyRateMax ?? 30 });
  const passwordIpLimiter = rateLimiter({ windowMs: 15 * 60 * 1000, max: config.passwordRateMax ?? 5 });
  const passwordGlobalLimiter = rateLimiter({ windowMs: 60 * 60 * 1000, max: config.passwordGlobalMax ?? 30 });
  // Match requests come from people without a login: a few per address per hour, and a daily cap for the whole team.
  const requestIpLimiter = rateLimiter({ windowMs: 60 * 60 * 1000, max: config.requestRateMax ?? 5 });
  const requestDailyLimiter = rateLimiter({ windowMs: 24 * 60 * 60 * 1000, max: config.requestDailyMax ?? 30 });

  const q = (sql) => db.prepare(sql);
  const team = () => q('SELECT name, min_players, timezone, active_season_id FROM team WHERE id = 1').get();
  const today = () => todayIn(team().timezone);

  function clientIp(req) {
    if (config.trustProxy) {
      const xf = req.headers['x-forwarded-for'];
      if (xf) return String(xf).split(',')[0].trim();
    }
    return req.socket.remoteAddress || 'unknown';
  }

  // ---------- auth ----------
  function sessionMember(req) {
    const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!sid || sid.length > 100) return null;
    const row = q(
      `SELECT m.id, m.name, m.role, m.discord_username FROM sessions s JOIN members m ON m.id = s.member_id
       WHERE s.id_hash = ? AND s.expires_at > ? AND m.active = 1`,
    ).get(hash(sid), Date.now());
    return row || null;
  }
  function apiKeyAuth(req) {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return null;
    const ip = clientIp(req);
    if (!apiKeyLimiter(ip)) throw new HttpError(429, 'too many requests');
    const row = q('SELECT id, name FROM api_keys WHERE key_hash = ?').get(hash(h.slice(7).trim()));
    if (!row) throw new HttpError(401, 'invalid API key');
    q("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
    return row;
  }
  const requireMember = (ctx) => {
    if (!ctx.member) throw new HttpError(401, 'login required: open your personal link');
    return ctx.member;
  };
  const requireAdmin = (ctx) => {
    const m = requireMember(ctx);
    if (m.role !== 'admin') throw new HttpError(403, 'admin only');
    return m;
  };

  /** Create a session for a member and return the Set-Cookie header value. */
  function startSession(memberId) {
    const sid = newToken();
    const maxAge = SESSION_DAYS * 86400;
    q('INSERT INTO sessions (id_hash, member_id, expires_at) VALUES (?, ?, ?)').run(hash(sid), memberId, Date.now() + maxAge * 1000);
    q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    return sessionCookie(sid, { secure: secureCookies, maxAgeSec: maxAge, path: cookiePath });
  }

  const linkFor = (token) => `${baseUrl}/l/${token}`;
  function createLink(memberId) {
    const token = newToken();
    const enc = config.linkKey ? encryptToken(token, config.linkKey) : null;
    q('UPDATE members SET link_hash = ?, link_enc = ? WHERE id = ?').run(hash(token), enc, memberId);
    return linkFor(token);
  }
  /** The member's current link, or null if it can't be shown (created before links were stored). */
  function currentLink(memberId) {
    const row = q('SELECT link_enc FROM members WHERE id = ?').get(memberId);
    const token = decryptToken(row?.link_enc, config.linkKey);
    return token ? linkFor(token) : null;
  }

  // ---------- data helpers ----------
  const getSeason = (id) => seasonRow(q('SELECT * FROM seasons WHERE id = ?').get(id));
  const allSeasons = () => q('SELECT * FROM seasons ORDER BY start_date').all().map(seasonRow);
  const seasonForDate = (date) =>
    seasonRow(q('SELECT * FROM seasons WHERE start_date <= ? AND end_date >= ?').get(date, date));
  /** The season everyone sees by default: the one an admin made active, otherwise chosen by date. */
  function currentSeason() {
    const { active_season_id: activeId } = q('SELECT active_season_id FROM team WHERE id = 1').get();
    const active = activeId ? getSeason(activeId) : null;
    if (active) return active;
    const t = today();
    return (
      seasonForDate(t) ||
      seasonRow(q('SELECT * FROM seasons WHERE start_date > ? ORDER BY start_date LIMIT 1').get(t)) ||
      seasonRow(q('SELECT * FROM seasons ORDER BY end_date DESC LIMIT 1').get())
    );
  }
  function assertNoOverlap(s, ignoreId = -1) {
    const clash = q('SELECT name FROM seasons WHERE id != ? AND start_date <= ? AND end_date >= ?').get(
      ignoreId, s.end_date, s.start_date,
    );
    if (clash) throw new HttpError(409, `overlaps with season "${clash.name}"`);
  }
  const activeMembers = () => q('SELECT id, name, discord_username FROM members WHERE active = 1 ORDER BY name').all();
  /** { "Mahboy": "_mahboy" } for active members who have set a Discord username. */
  const discordNames = (members) => Object.fromEntries(members.filter((m) => m.discord_username).map((m) => [m.name, m.discord_username]));

  function overview(season, from, to) {
    const rows = q('SELECT member_id, date, time, status FROM availability WHERE date >= ? AND date <= ?').all(from, to);
    const away = q('SELECT member_id, date FROM away_days WHERE date >= ? AND date <= ?').all(from, to);
    const members = activeMembers();
    return { ...buildOverview({ season, members, rows, away, from, to, minPlayers: team().min_players }), discord_usernames: discordNames(members) };
  }
  function rangeFromQuery(url, season) {
    let from = url.searchParams.get('from');
    let to = url.searchParams.get('to');
    const days = Number(url.searchParams.get('days') || 0);
    if (from && !isDate(from)) throw bad('from must be YYYY-MM-DD');
    if (to && !isDate(to)) throw bad('to must be YYYY-MM-DD');
    if (!from) from = days ? today() : season.start_date;
    if (!to) to = days ? addDays(from, Math.min(Math.max(days, 1), 120) - 1) : season.end_date;
    return { from, to };
  }

  // ---------- routes ----------
  const routes = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, re, keys, handler });
  };

  // Personal login link
  route('GET', '/l/:token', (ctx, res) => {
    if (!loginLimiter(clientIp(ctx.req))) throw new HttpError(429, 'too many login attempts, try again later');
    const m = q('SELECT id FROM members WHERE link_hash = ? AND active = 1').get(hash(ctx.params.token));
    if (!m) {
      res.writeHead(302, { Location: `${home}?login=invalid`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    res.writeHead(302, { Location: home, 'Set-Cookie': startSession(m.id), 'Cache-Control': 'no-store' });
    res.end();
  });

  // Admin password login (optional; set with `cli.js set-password`). Body: { name, password }
  route('POST', '/api/login', (ctx, res) => {
    const ip = clientIp(ctx.req);
    // Per-address limit, plus a total limit so many addresses together can't guess either.
    if (!passwordIpLimiter(ip) || !passwordGlobalLimiter('all')) {
      throw new HttpError(429, 'too many login attempts, try again later');
    }
    const { name } = ctx.body;
    const password = normalizePassword(ctx.body.password);
    if (typeof name !== 'string' || typeof password !== 'string' || name.length > 64 || password.length > 200) {
      throw new HttpError(401, 'wrong name or password');
    }
    const m = q("SELECT id, password_hash FROM members WHERE name = ? AND active = 1 AND role = 'admin'").get(name.trim());
    // Always run the slow check, so the response time doesn't reveal whether the name exists.
    const ok = verifyPassword(password, m?.password_hash || DUMMY_HASH) && Boolean(m?.password_hash);
    if (!ok) throw new HttpError(401, 'wrong name or password');
    res.setHeader('Set-Cookie', startSession(m.id));
    return { ok: true };
  });

  // ---------- Log in with Discord (optional, see docs/decisions/0009-discord-login.md) ----------
  // OAuth2 authorization code flow with state + PKCE. Discord accounts are only ever *connected* to
  // existing members (from Profile); logging in with an unknown Discord account never creates one.
  const discordOn = Boolean(config.discordClientId && config.discordClientSecret);
  const discordApi = (config.discordApiBase || 'https://discord.com/api').replace(/\/$/, '');
  const discordAuthorize = config.discordAuthorizeUrl || 'https://discord.com/oauth2/authorize';
  const discordRedirect = `${baseUrl}/auth/discord/callback`;
  const OAUTH_COOKIE = 'cs_discord_state';
  const OAUTH_MS = 10 * 60 * 1000;
  const oauthStates = new Map(); // state -> { verifier, mode, memberId, expires }; single use, in memory
  const oauthCookie = (value, maxAgeSec) =>
    [`${OAUTH_COOKIE}=${value}`, `Path=${cookiePath}`, 'HttpOnly', 'SameSite=Lax', secureCookies ? 'Secure' : '', `Max-Age=${maxAgeSec}`]
      .filter(Boolean).join('; ');
  function redirect(res, location, cookies) {
    res.writeHead(302, { Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store' });
    res.end();
  }
  const requireDiscord = () => {
    if (!discordOn) throw new HttpError(404, 'not found');
  };

  /** Exchange the code for a token, read the Discord user, and forget the token. Never logs codes or tokens. */
  async function discordUser(code, verifier) {
    const basic = Buffer.from(`${config.discordClientId}:${config.discordClientSecret}`).toString('base64');
    const tokenRes = await fetch(`${discordApi}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: discordRedirect, code_verifier: verifier }),
      signal: AbortSignal.timeout(10000),
    });
    if (!tokenRes.ok) throw new Error(`Discord token request failed (HTTP ${tokenRes.status})`);
    const accessToken = (await tokenRes.json())?.access_token;
    if (typeof accessToken !== 'string') throw new Error('Discord gave no access token');
    const userRes = await fetch(`${discordApi}/users/@me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!userRes.ok) throw new Error(`Discord user request failed (HTTP ${userRes.status})`);
    const u = await userRes.json();
    if (typeof u?.id !== 'string' || !/^\d{5,25}$/.test(u.id)) throw new Error('unexpected Discord user data');
    return { id: u.id, username: typeof u.username === 'string' ? u.username : '' };
  }
  /** Keep the stored Discord username (used for @mentions) in sync, if it is valid and not taken. */
  function syncDiscordUsername(memberId, username) {
    try {
      const u = cleanDiscordUsername(username);
      if (u && !q('SELECT 1 FROM members WHERE discord_username = ? AND id != ?').get(u, memberId)) {
        q('UPDATE members SET discord_username = ? WHERE id = ?').run(u, memberId);
      }
    } catch {
      // old-style or unusual username: keep the one the member typed
    }
  }

  // Public: lets the login screen know whether to show the Discord button.
  route('GET', '/api/auth/options', () => ({ discord: discordOn }));

  // Step 1: send the browser to Discord. mode=login (from the login screen) or mode=connect (from Profile).
  route('GET', '/auth/discord/start', (ctx, res) => {
    requireDiscord();
    if (!loginLimiter(clientIp(ctx.req))) throw new HttpError(429, 'too many login attempts, try again later');
    const mode = ctx.url.searchParams.get('mode') === 'connect' ? 'connect' : 'login';
    if (mode === 'connect') requireMember(ctx);
    goToDiscord(res, { mode, memberId: ctx.member?.id ?? null });
  });

  // One-time invite link from an admin: opens Discord straight away, and on return connects that
  // Discord account to the invited member and logs them in. The invite is used up only on success,
  // so link previews (WhatsApp, Discord) or a cancelled attempt don't burn it.
  const INVITE_DAYS = 7;
  route('GET', '/i/:token', (ctx, res) => {
    if (!loginLimiter(clientIp(ctx.req))) throw new HttpError(429, 'too many login attempts, try again later');
    const inviteHash = hash(ctx.params.token);
    const m = discordOn && q('SELECT id FROM members WHERE invite_hash = ? AND invite_expires > ? AND active = 1').get(inviteHash, Date.now());
    if (!m) return redirect(res, `${home}?login=invite-invalid`, []);
    goToDiscord(res, { mode: 'invite', memberId: m.id, inviteHash });
  });

  function goToDiscord(res, { mode, memberId, inviteHash = null }) {
    const now = Date.now();
    for (const [k, v] of oauthStates) if (v.expires < now) oauthStates.delete(k);
    if (oauthStates.size >= 1000) throw new HttpError(429, 'too many login attempts, try again later');
    const state = newToken();
    const verifier = newToken();
    oauthStates.set(state, { verifier, mode, memberId, inviteHash, expires: now + OAUTH_MS });
    const url = new URL(discordAuthorize);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: config.discordClientId,
      scope: 'identify',
      redirect_uri: discordRedirect,
      state,
      code_challenge: pkceChallenge(verifier),
      code_challenge_method: 'S256',
      prompt: 'none', // skip Discord's "Authorize" screen if the player already approved the app once
    }).toString();
    redirect(res, url.href, oauthCookie(state, OAUTH_MS / 1000));
  }

  // Step 2: Discord sends the browser back here with ?code=...&state=...
  route('GET', '/auth/discord/callback', async (ctx, res) => {
    requireDiscord();
    if (!loginLimiter(clientIp(ctx.req))) throw new HttpError(429, 'too many login attempts, try again later');
    const p = ctx.url.searchParams;
    const state = p.get('state') || '';
    const saved = state.length > 0 && state.length < 100 ? oauthStates.get(state) : undefined;
    if (saved) oauthStates.delete(state); // single use
    const clear = oauthCookie('', 0);
    const back = (query) => redirect(res, `${home}?${query}`, clear);
    // The state must exist, be fresh, AND match this browser's cookie. This stops anyone from
    // tricking a browser into finishing a login (or a connect) that someone else started.
    const cookieState = parseCookies(ctx.req.headers.cookie)[OAUTH_COOKIE] || '';
    if (!saved || saved.expires < Date.now() || cookieState !== state) return back('login=discord-failed');
    const fail = (why) => back(saved.mode === 'connect' ? `discord=${why}` : saved.mode === 'invite' && why === 'cancelled' ? 'login=invite-cancelled' : `login=discord-${why}`);
    if (p.get('error') || !p.get('code')) return fail('cancelled');

    let user;
    try {
      user = await discordUser(p.get('code'), saved.verifier);
    } catch (e) {
      console.error('Log in with Discord:', e.message);
      return fail('failed');
    }

    if (saved.mode === 'login') {
      const m = q('SELECT id FROM members WHERE discord_id = ? AND active = 1').get(user.id);
      if (!m) return back('login=discord-unknown');
      syncDiscordUsername(m.id, user.username);
      return redirect(res, home, [clear, startSession(m.id)]);
    }
    if (saved.mode === 'invite') {
      // The invite must still be the same, unexpired and the member still active (an admin may have
      // made a new invite, or deactivated them, while they were on Discord).
      const m = q('SELECT id FROM members WHERE id = ? AND invite_hash = ? AND invite_expires > ? AND active = 1')
        .get(saved.memberId, saved.inviteHash, Date.now());
      if (!m) return back('login=invite-invalid');
      if (q('SELECT 1 FROM members WHERE discord_id = ? AND id != ?').get(user.id, m.id)) return back('login=discord-taken');
      q('UPDATE members SET discord_id = ?, invite_hash = NULL, invite_expires = NULL WHERE id = ?').run(user.id, m.id);
      syncDiscordUsername(m.id, user.username);
      return redirect(res, `${home}?discord=connected`, [clear, startSession(m.id)]);
    }
    // connect: must still be the same logged-in member who started it
    if (!ctx.member || ctx.member.id !== saved.memberId) return back('discord=failed');
    if (q('SELECT 1 FROM members WHERE discord_id = ? AND id != ?').get(user.id, ctx.member.id)) return back('discord=taken');
    q('UPDATE members SET discord_id = ? WHERE id = ?').run(user.id, ctx.member.id);
    syncDiscordUsername(ctx.member.id, user.username);
    return back('discord=connected');
  });

  // Disconnect your own Discord account (your link keeps working).
  route('DELETE', '/api/me/discord', (ctx) => {
    const m = requireMember(ctx);
    q('UPDATE members SET discord_id = NULL WHERE id = ?').run(m.id);
    return { ok: true };
  });

  route('POST', '/api/logout', (ctx, res) => {
    const sid = parseCookies(ctx.req.headers.cookie)[SESSION_COOKIE];
    if (sid) q('DELETE FROM sessions WHERE id_hash = ?').run(hash(sid));
    res.setHeader('Set-Cookie', sessionCookie('', { secure: secureCookies, maxAgeSec: 0, path: cookiePath }));
    return { ok: true };
  });

  route('GET', '/api/me', (ctx) => {
    const m = requireMember(ctx);
    const connected = Boolean(q('SELECT discord_id FROM members WHERE id = ?').get(m.id)?.discord_id);
    const openRequests = m.role === 'admin' ? q("SELECT COUNT(*) AS n FROM match_requests WHERE status = 'open'").get().n : undefined;
    return { member: m, team: team(), today: today(), discord: { enabled: discordOn, connected }, open_requests: openRequests };
  });

  // Change your own name (e.g. to your Discord username, so copied names can ping you).
  function renameMember(id, input) {
    const name = cleanMemberName(input);
    if (q('SELECT 1 FROM members WHERE name = ? AND id != ?').get(name, id)) throw new HttpError(409, 'name already taken');
    q('UPDATE members SET name = ? WHERE id = ?').run(name, id);
    return name;
  }
  function setDiscord(id, input) {
    const u = cleanDiscordUsername(input);
    if (u && q('SELECT 1 FROM members WHERE discord_username = ? AND id != ?').get(u, id)) {
      throw new HttpError(409, 'Discord username already used by another member');
    }
    q('UPDATE members SET discord_username = ? WHERE id = ?').run(u, id);
  }
  // Change your own name and/or Discord username.
  route('PATCH', '/api/me', (ctx) => {
    const m = requireMember(ctx);
    const b = ctx.body;
    if (b.name === undefined && b.discord_username === undefined) throw bad('name or discord_username is required');
    tx(db, () => {
      if (b.name !== undefined) renameMember(m.id, b.name);
      if (b.discord_username !== undefined) setDiscord(m.id, b.discord_username);
    });
    return { member: q('SELECT id, name, role, discord_username FROM members WHERE id = ?').get(m.id) };
  });

  // A member's own login link (to open the app on another device).
  route('GET', '/api/me/link', (ctx) => {
    const m = requireMember(ctx);
    return { link: currentLink(m.id) };
  });
  // Make a new link for yourself. The old link stops working; logged-in devices stay logged in.
  route('POST', '/api/me/link', (ctx) => {
    const m = requireMember(ctx);
    return { link: createLink(m.id) };
  });

  route('GET', '/api/seasons', (ctx) => {
    requireMember(ctx);
    const cur = currentSeason();
    const { active_season_id: activeId } = team();
    // current_id = the season shown by default; active_season_id = chosen by an admin (null = automatic by date)
    return { seasons: allSeasons(), current_id: cur?.id ?? null, active_season_id: activeId ?? null };
  });

  // Team overview for a season (any logged-in member)
  route('GET', '/api/overview', (ctx) => {
    requireMember(ctx);
    const id = ctx.url.searchParams.get('season');
    const season = id ? getSeason(Number(id)) : currentSeason();
    if (!season) throw new HttpError(404, 'no season');
    const { from, to } = rangeFromQuery(ctx.url, season);
    // Match requests and bookings for these days. Players see them too (0016), but never the contact.
    const requests = q(
      "SELECT id, date, time, team_name, note, status FROM match_requests WHERE status IN ('open', 'accepted') AND date >= ? AND date <= ? ORDER BY date, time",
    ).all(from, to);
    return { season, ...overview(season, from, to), requests };
  });

  // My own availability
  route('GET', '/api/my', (ctx) => {
    const m = requireMember(ctx);
    const id = ctx.url.searchParams.get('season');
    const season = id ? getSeason(Number(id)) : currentSeason();
    if (!season) throw new HttpError(404, 'no season');
    let memberId = m.id;
    const other = ctx.url.searchParams.get('member_id');
    if (other && Number(other) !== m.id) {
      if (m.role !== 'admin') throw new HttpError(403, 'you can only view your own availability here');
      memberId = Number(other);
    }
    const rows = q('SELECT date, time, status FROM availability WHERE member_id = ? AND date >= ? AND date <= ?').all(
      memberId, season.start_date, season.end_date,
    );
    const days = {};
    for (const r of rows) (days[r.date] ||= {})[r.time] = r.status;
    // Away days (whole day "can't play"). The note is private: only shown here, to the member and admins.
    const away = {};
    for (const r of q('SELECT date, note FROM away_days WHERE member_id = ? AND date >= ? AND date <= ?').all(
      memberId, season.start_date, season.end_date,
    )) away[r.date] = { note: r.note };
    return { season, days, away };
  });

  /**
   * Body: { days: [ { date: "2026-08-03", available: ["19:00","19:30"] } ] }
   *   available = list of start times that work; all other slots of that day become "no".
   *   available = null clears the day (back to "not answered").
   * Or: { date, away: true, note?: "wedding" } marks the whole day as "can't play" (away). The note is optional.
   *   A day is either away or has start-time answers: saving one clears the other.
   * Admins may pass member_id to edit someone else (e.g. a player without a phone).
   */
  route('PUT', '/api/my', (ctx) => {
    const me = requireMember(ctx);
    const body = ctx.body;
    let memberId = me.id;
    if (body.member_id !== undefined && body.member_id !== me.id) {
      if (me.role !== 'admin') throw new HttpError(403, 'you can only edit your own availability');
      const target = q('SELECT id FROM members WHERE id = ?').get(body.member_id);
      if (!target) throw new HttpError(404, 'member not found');
      memberId = target.id;
    }
    if (!Array.isArray(body.days) || body.days.length < 1 || body.days.length > 31) throw bad('days must be a list of 1-31 items');
    const t = today();
    const plan = body.days.map((d) => {
      if (!d || !isDate(d.date)) throw bad('each day needs a date YYYY-MM-DD');
      if (d.date < t && me.role !== 'admin') throw new HttpError(403, `${d.date} is in the past`);
      const season = seasonForDate(d.date);
      if (!season || !season.weekdays.includes(isoWeekday(d.date))) {
        throw bad(`${d.date} is not a game day in any season`);
      }
      if (d.away !== undefined) {
        if (d.away !== true) throw bad(`away must be true for ${d.date}`);
        if (d.available !== undefined) throw bad(`send either away or available for ${d.date}, not both`);
        return { date: d.date, away: true, note: cleanAwayNote(d.note) };
      }
      if (d.note !== undefined) throw bad(`note is only allowed with away for ${d.date}`);
      if (d.available !== null) {
        if (!Array.isArray(d.available) || !d.available.every((x) => isTime(x) && season.slot_times.includes(x))) {
          throw bad(`invalid times for ${d.date}`);
        }
      }
      return { date: d.date, available: d.available, slots: season.slot_times };
    });
    const del = q('DELETE FROM availability WHERE member_id = ? AND date = ?');
    const ins = q('INSERT INTO availability (member_id, date, time, status) VALUES (?, ?, ?, ?)');
    const delAway = q('DELETE FROM away_days WHERE member_id = ? AND date = ?');
    const insAway = q('INSERT INTO away_days (member_id, date, note) VALUES (?, ?, ?)');
    tx(db, () => {
      for (const p of plan) {
        del.run(memberId, p.date);
        delAway.run(memberId, p.date);
        if (p.away) {
          insAway.run(memberId, p.date, p.note);
          continue;
        }
        if (p.available === null) continue;
        for (const time of p.slots) ins.run(memberId, p.date, time, p.available.includes(time) ? 'yes' : 'no');
      }
    });
    return { ok: true, updated: plan.length };
  });

  // ---------- admin ----------
  route('GET', '/api/admin/members', (ctx) => {
    requireAdmin(ctx);
    return {
      members: q(
        `SELECT id, name, role, active, created_at, discord_username, password_hash IS NOT NULL AS has_password,
           discord_id IS NOT NULL AS discord_connected,
           CASE WHEN invite_expires > ? THEN invite_expires END AS invite_expires_ms
         FROM members ORDER BY active DESC, name`,
      ).all(Date.now()).map(({ invite_expires_ms: ms, ...m }) => ({ ...m, invite_expires: ms ? new Date(ms).toISOString() : null })),
      discord_login: discordOn,
    };
  });
  route('POST', '/api/admin/members', (ctx) => {
    requireAdmin(ctx);
    const name = cleanMemberName(ctx.body.name);
    const role = ctx.body.role === 'admin' ? 'admin' : 'player';
    if (q('SELECT 1 FROM members WHERE name = ?').get(name)) throw new HttpError(409, 'name already taken');
    const { lastInsertRowid } = q('INSERT INTO members (name, role) VALUES (?, ?)').run(name, role);
    const id = Number(lastInsertRowid);
    // With Discord login on, a new member also gets a one-time Discord invite (the link stays as a backup).
    return { member: { id, name, role, active: 1 }, link: createLink(id), ...(discordOn ? createInvite(id) : {}) };
  });
  function guardLastAdmin(id, change) {
    const m = q('SELECT role, active FROM members WHERE id = ?').get(id);
    if (!m) throw new HttpError(404, 'member not found');
    const losesAdmin = m.role === 'admin' && m.active && (change.role === 'player' || change.active === false || change.delete);
    if (losesAdmin) {
      const { n } = q("SELECT COUNT(*) n FROM members WHERE role = 'admin' AND active = 1").get();
      if (n <= 1) throw new HttpError(409, 'cannot remove the last admin');
    }
    return m;
  }
  route('PATCH', '/api/admin/members/:id', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    const b = ctx.body;
    guardLastAdmin(id, b);
    tx(db, () => {
      if (b.name !== undefined) renameMember(id, b.name);
      if (b.discord_username !== undefined) setDiscord(id, b.discord_username);
    });
    if (b.role !== undefined) {
      if (!['admin', 'player'].includes(b.role)) throw bad('role must be admin or player');
      q('UPDATE members SET role = ? WHERE id = ?').run(b.role, id);
      // A demoted admin loses their password, so a later promotion doesn't revive an old one.
      if (b.role === 'player') q('UPDATE members SET password_hash = NULL WHERE id = ?').run(id);
    }
    if (b.password_off === true) {
      // Admins can turn off a password from the app. Setting one requires server access (cli.js).
      q('UPDATE members SET password_hash = NULL WHERE id = ?').run(id);
    }
    if (b.active !== undefined) {
      if (typeof b.active !== 'boolean') throw bad('active must be true/false');
      q('UPDATE members SET active = ? WHERE id = ?').run(b.active ? 1 : 0, id);
      if (!b.active) q('DELETE FROM sessions WHERE member_id = ?').run(id);
    }
    return { member: q('SELECT id, name, role, active, discord_username FROM members WHERE id = ?').get(id) };
  });
  route('GET', '/api/admin/members/:id/link', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    if (!q('SELECT 1 FROM members WHERE id = ?').get(id)) throw new HttpError(404, 'member not found');
    return { link: currentLink(id) };
  });
  route('POST', '/api/admin/members/:id/link', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    if (!q('SELECT 1 FROM members WHERE id = ?').get(id)) throw new HttpError(404, 'member not found');
    // New link invalidates the old link AND logs the member out everywhere.
    q('DELETE FROM sessions WHERE member_id = ?').run(id);
    return { link: createLink(id) };
  });
  // Make a one-time Discord invite link for a member (replaces any earlier invite). Shown once.
  function createInvite(id) {
    const token = newToken();
    const expires = Date.now() + INVITE_DAYS * 86400 * 1000;
    q('UPDATE members SET invite_hash = ?, invite_expires = ? WHERE id = ?').run(hash(token), expires, id);
    return { invite: `${baseUrl}/i/${token}`, invite_expires: new Date(expires).toISOString() };
  }
  route('POST', '/api/admin/members/:id/invite', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    const m = q('SELECT active FROM members WHERE id = ?').get(id);
    if (!m) throw new HttpError(404, 'member not found');
    if (!discordOn) throw new HttpError(409, 'Log in with Discord is off on this server');
    if (!m.active) throw new HttpError(409, 'activate the member first');
    return createInvite(id);
  });
  // Disconnect someone's Discord login (e.g. their Discord account was taken over). Their link keeps working.
  route('DELETE', '/api/admin/members/:id/discord', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    if (!q('SELECT 1 FROM members WHERE id = ?').get(id)) throw new HttpError(404, 'member not found');
    q('UPDATE members SET discord_id = NULL WHERE id = ?').run(id);
    return { ok: true };
  });
  route('DELETE', '/api/admin/members/:id', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    guardLastAdmin(id, { delete: true });
    q('DELETE FROM members WHERE id = ?').run(id);
    return { ok: true };
  });

  route('POST', '/api/admin/seasons', (ctx) => {
    requireAdmin(ctx);
    const s = validateSeason(ctx.body);
    assertNoOverlap(s);
    const { lastInsertRowid } = q(
      'INSERT INTO seasons (name, start_date, end_date, slot_times, weekdays) VALUES (?, ?, ?, ?, ?)',
    ).run(s.name, s.start_date, s.end_date, JSON.stringify(s.slot_times), JSON.stringify(s.weekdays));
    return { season: getSeason(Number(lastInsertRowid)) };
  });
  route('PATCH', '/api/admin/seasons/:id', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    const existing = getSeason(id);
    if (!existing) throw new HttpError(404, 'season not found');
    const s = validateSeason(ctx.body, existing);
    assertNoOverlap(s, id);
    q('UPDATE seasons SET name = ?, start_date = ?, end_date = ?, slot_times = ?, weekdays = ? WHERE id = ?').run(
      s.name, s.start_date, s.end_date, JSON.stringify(s.slot_times), JSON.stringify(s.weekdays), id,
    );
    return { season: getSeason(id) };
  });
  route('DELETE', '/api/admin/seasons/:id', (ctx) => {
    requireAdmin(ctx);
    const id = Number(ctx.params.id);
    q('UPDATE team SET active_season_id = NULL WHERE id = 1 AND active_season_id = ?').run(id);
    q('DELETE FROM seasons WHERE id = ?').run(id);
    return { ok: true };
  });

  route('PATCH', '/api/admin/team', (ctx) => {
    requireAdmin(ctx);
    const b = ctx.body;
    if (b.name !== undefined) q('UPDATE team SET name = ? WHERE id = 1').run(cleanName(b.name));
    if (b.min_players !== undefined) {
      if (!Number.isInteger(b.min_players) || b.min_players < 1 || b.min_players > 20) throw bad('min_players must be 1-20');
      q('UPDATE team SET min_players = ? WHERE id = 1').run(b.min_players);
    }
    if (b.timezone !== undefined) {
      if (!isValidTimezone(b.timezone)) throw bad('unknown timezone');
      q('UPDATE team SET timezone = ? WHERE id = 1').run(b.timezone);
    }
    if (b.active_season_id !== undefined) {
      // null = automatic (by date); otherwise the id of an existing season
      if (b.active_season_id !== null && !(Number.isInteger(b.active_season_id) && getSeason(b.active_season_id))) {
        throw bad('active_season_id must be an existing season id or null');
      }
      q('UPDATE team SET active_season_id = ? WHERE id = 1').run(b.active_season_id);
    }
    return { team: team() };
  });

  route('GET', '/api/admin/api-keys', (ctx) => {
    requireAdmin(ctx);
    return { keys: q('SELECT id, name, created_at, last_used_at FROM api_keys ORDER BY id').all() };
  });
  route('POST', '/api/admin/api-keys', (ctx) => {
    requireAdmin(ctx);
    const name = cleanName(ctx.body.name);
    const key = 'cskey_' + newToken();
    q('INSERT INTO api_keys (name, key_hash) VALUES (?, ?)').run(name, hash(key));
    return { name, key, note: 'Shown only once. Store it in your bot/AI secrets.' };
  });
  route('DELETE', '/api/admin/api-keys/:id', (ctx) => {
    requireAdmin(ctx);
    q('DELETE FROM api_keys WHERE id = ?').run(Number(ctx.params.id));
    return { ok: true };
  });

  // ---------- public availability link (no login, no names) ----------
  // Anyone with the secret link sees which start times have enough players in one week. See decision 0011.
  const publicLinkFor = (token) => `${baseUrl}/p/${token}`;
  function publicTeam(token) {
    if (!token || token.length > 100) return null;
    return q('SELECT name, timezone, public_week FROM team WHERE id = 1 AND public_hash = ?').get(hash(token)) || null;
  }
  route('GET', '/p/:token', (ctx, res) => {
    // The page itself has no data; it loads /api/public/:token, which checks the token.
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.end(fs.readFileSync(path.join(PUBLIC_DIR, 'public.html')));
  });
  route('GET', '/api/public/:token', (ctx, res) => {
    const t = publicTeam(ctx.params.token);
    if (!t) throw new HttpError(404, 'this link does not work');
    res.setHeader('X-Robots-Tag', 'noindex');
    const now = todayIn(t.timezone);
    const from = publicWeekStart(t.public_week, now);
    const to = addDays(from, 6);
    // A week can touch two seasons; seasons never overlap, so their days don't either.
    const seasons = q('SELECT * FROM seasons WHERE start_date <= ? AND end_date >= ? ORDER BY start_date').all(to, from).map(seasonRow);
    const days = seasons.flatMap((s) => overview(s, from, to).days);
    return { team: { name: t.name, timezone: t.timezone }, today: now, week_start: from, week_end: to, days: publicDays(days, now, slotRequests(from, to)) };
  });
  /** Open and accepted requests for start times in a date range: only date, time and status (no names). */
  const slotRequests = (from, to) =>
    q("SELECT date, time, status FROM match_requests WHERE status IN ('open', 'accepted') AND time IS NOT NULL AND date >= ? AND date <= ?").all(from, to);
  /** Delete old requests: anything decided or past more than 60 days ago (accepted ones once their day is 60 days past). */
  function pruneRequests() {
    q("DELETE FROM match_requests WHERE created_at < datetime('now', '-60 days') AND (status != 'accepted' OR date IS NULL OR date < ?)").run(addDays(today(), -60));
  }
  // An opponent asks for a start time (or suggests another one). See docs/decisions/0016-match-requests.md.
  route('POST', '/api/public/:token/requests', (ctx) => {
    const t = publicTeam(ctx.params.token);
    if (!t) throw new HttpError(404, 'this link does not work');
    const ip = clientIp(ctx.req);
    if (!requestIpLimiter(ip) || !requestDailyLimiter('team')) throw new HttpError(429, 'too many requests, try again later');
    const r = cleanMatchRequest(ctx.body);
    if (r.time) {
      const now = todayIn(t.timezone);
      const from = publicWeekStart(t.public_week, now);
      const to = addDays(from, 6);
      if (r.date < now || r.date < from || r.date > to) throw bad('that day is not on the calendar');
      const season = seasonForDate(r.date);
      const day = season && overview(season, r.date, r.date).days.find((d) => d.date === r.date);
      if (!day?.slots.some((s) => s.time === r.time && s.enough)) throw new HttpError(409, 'that time is not open');
      if (q("SELECT 1 FROM match_requests WHERE date = ? AND time = ? AND status IN ('open', 'accepted')").get(r.date, r.time)) {
        throw new HttpError(409, 'that time was just requested by another team');
      }
    }
    pruneRequests();
    q('INSERT INTO match_requests (date, time, team_name, contact, note) VALUES (?, ?, ?, ?, ?)').run(r.date, r.time, r.team_name, r.contact, r.note);
    return { ok: true };
  });
  function publicLinkInfo() {
    const r = q('SELECT public_hash, public_enc, public_week FROM team WHERE id = 1').get();
    const token = decryptToken(r.public_enc, config.linkKey);
    return {
      enabled: Boolean(r.public_hash),
      link: r.public_hash && token ? publicLinkFor(token) : null,
      week: r.public_week, // null = automatic (this week)
      showing_week: publicWeekStart(r.public_week, today()),
    };
  }
  route('GET', '/api/admin/public-link', (ctx) => {
    requireAdmin(ctx);
    return publicLinkInfo();
  });
  // Create the link, or replace it (the old one stops working).
  route('POST', '/api/admin/public-link', (ctx) => {
    requireAdmin(ctx);
    const token = newToken();
    const enc = config.linkKey ? encryptToken(token, config.linkKey) : null;
    q('UPDATE team SET public_hash = ?, public_enc = ? WHERE id = 1').run(hash(token), enc);
    return { ...publicLinkInfo(), link: publicLinkFor(token) };
  });
  route('PATCH', '/api/admin/public-link', (ctx) => {
    requireAdmin(ctx);
    const { week } = ctx.body;
    if (week !== null && !(isDate(week) && isoWeekday(week) === 1)) throw bad('week must be a Monday (YYYY-MM-DD) or null');
    q('UPDATE team SET public_week = ? WHERE id = 1').run(week);
    return publicLinkInfo();
  });
  route('DELETE', '/api/admin/public-link', (ctx) => {
    requireAdmin(ctx);
    q('UPDATE team SET public_hash = NULL, public_enc = NULL WHERE id = 1').run();
    return publicLinkInfo();
  });

  // Match requests (admins): open ones first, then upcoming bookings, then the latest decided ones.
  route('GET', '/api/admin/requests', (ctx) => {
    requireAdmin(ctx);
    pruneRequests();
    const requests = q(
      `SELECT r.id, r.date, r.time, r.team_name, r.contact, r.note, r.status, r.created_at, r.decided_at, m.name AS decided_by
       FROM match_requests r LEFT JOIN members m ON m.id = r.decided_by
       WHERE r.status = 'open' OR (r.status = 'accepted' AND r.date >= ?) OR r.decided_at >= datetime('now', '-14 days')
       ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END, r.date IS NULL, r.date, r.time, r.created_at DESC
       LIMIT 100`,
    ).all(today());
    return { requests };
  });
  // An admin adds a booking by hand (e.g. agreed in Discord). Any date and start time, e.g. 20:15.
  route('POST', '/api/admin/requests', (ctx) => {
    const admin = requireAdmin(ctx);
    const b = cleanMatchRequest(ctx.body);
    if (!b.time) throw bad('date and time are required for a booking');
    if (q("SELECT 1 FROM match_requests WHERE date = ? AND time = ? AND status = 'accepted'").get(b.date, b.time)) {
      throw new HttpError(409, 'there is already a booking at that time');
    }
    tx(db, () => {
      q("INSERT INTO match_requests (date, time, team_name, contact, note, status, decided_at, decided_by) VALUES (?, ?, ?, ?, ?, 'accepted', datetime('now'), ?)")
        .run(b.date, b.time, b.team_name, b.contact, b.note, admin.id);
      // Open requests for the same start time can't happen anymore.
      q("UPDATE match_requests SET status = 'declined', decided_at = datetime('now'), decided_by = ? WHERE date = ? AND time = ? AND status = 'open'")
        .run(admin.id, b.date, b.time);
    });
    return { ok: true };
  });
  // Accept or decline an open request; cancel an accepted one.
  route('PATCH', '/api/admin/requests/:id', (ctx) => {
    const admin = requireAdmin(ctx);
    const { status } = ctx.body;
    const r = q('SELECT id, date, time, status FROM match_requests WHERE id = ?').get(Number(ctx.params.id));
    if (!r) throw new HttpError(404, 'request not found');
    const allowed = { open: ['accepted', 'declined'], accepted: ['cancelled'] }[r.status] || [];
    if (!allowed.includes(status)) throw bad(`a ${r.status} request can't become ${status}`);
    tx(db, () => {
      q("UPDATE match_requests SET status = ?, decided_at = datetime('now'), decided_by = ? WHERE id = ?").run(status, admin.id, r.id);
      if (status === 'accepted' && r.time) {
        // Only one booking per start time: other open requests for it are declined.
        q("UPDATE match_requests SET status = 'declined', decided_at = datetime('now'), decided_by = ? WHERE id != ? AND date = ? AND time = ? AND status = 'open'")
          .run(admin.id, r.id, r.date, r.time);
      }
    });
    return { ok: true };
  });

  // ---------- read-only API for bots / AI (API key or session) ----------
  const requireReader = (ctx) => {
    if (ctx.apiKey || ctx.member) return;
    throw new HttpError(401, 'send Authorization: Bearer <api key>');
  };
  route('GET', '/api/v1/overview', (ctx) => {
    requireReader(ctx);
    const season = currentSeason();
    if (!season) throw new HttpError(404, 'no season');
    const { from, to } = rangeFromQuery(ctx.url, season);
    return { team: team(), today: today(), season, ...overview(season, from, to) };
  });
  // Who still has to fill in the coming week(s): ready-made input for reminder messages.
  route('GET', '/api/v1/reminders', (ctx) => {
    requireReader(ctx);
    const season = currentSeason();
    if (!season) throw new HttpError(404, 'no season');
    const from = today() < season.start_date ? season.start_date : today();
    const days = Math.min(Math.max(Number(ctx.url.searchParams.get('days') || 7), 1), 60);
    const to = addDays(from, days - 1);
    const ov = overview(season, from, to);
    const missing = {};
    const discord = ov.discord_usernames;
    for (const d of ov.days) for (const name of d.not_answered) (missing[name] ||= []).push(d.date);
    return {
      team: team(),
      from,
      to,
      members_missing_days: missing,
      discord_usernames: discord,
      best_slots: ov.best_slots.slice(0, 10),
      days_without_enough_players: ov.days.filter((d) => !d.slots.some((s) => s.enough)).map((d) => d.date),
    };
  });

  // ---------- request handler ----------
  async function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size <= MAX_BODY) chunks.push(c);
        else if (size > MAX_BODY * 16) req.destroy(); // abusive upload: just drop it
      });
      req.on('end', () => (size > MAX_BODY ? reject(new HttpError(413, 'body too large')) : resolve(Buffer.concat(chunks).toString('utf8'))));
      req.on('error', reject);
    });
  }

  return async function handler(req, res) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://x');
      // HEAD is answered like GET (Node leaves out the body). Uptime monitors use HEAD.
      const method = req.method === 'HEAD' ? 'GET' : req.method;

      // Health check is always available at the root (used by Docker and monitoring).
      if (method === 'GET' && url.pathname === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end('ok');
      }

      let pathname = url.pathname;
      if (basePath) {
        if (pathname === basePath || pathname === '/') {
          // ".../cs-kalenteri" -> ".../cs-kalenteri/" so relative links in the page work
          res.writeHead(302, { Location: home + url.search, 'Cache-Control': 'no-store' });
          return res.end();
        }
        if (!pathname.startsWith(basePath + '/')) throw new HttpError(404, 'not found');
        pathname = pathname.slice(basePath.length);
      }

      if (method === 'GET' && STATIC[pathname]) {
        const [file, type] = STATIC[pathname];
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': file === 'index.html' ? 'no-store' : 'no-cache' });
        return res.end(fs.readFileSync(path.join(PUBLIC_DIR, file)));
      }
      const r = routes.find((x) => x.method === method && x.re.test(pathname));
      if (!r) {
        const exists = routes.some((x) => x.re.test(pathname));
        throw new HttpError(exists ? 405 : 404, exists ? 'method not allowed' : 'not found');
      }

      const ctx = { req, url, params: {}, body: {} };
      const m = pathname.match(r.re);
      r.keys.forEach((k, i) => (ctx.params[k] = decodeURIComponent(m[i + 1])));

      if (method !== 'GET') {
        // CSRF defence: state changes must be same-origin JSON requests.
        const origin = req.headers.origin;
        if (origin && origin !== expectedOrigin) throw new HttpError(403, 'cross-origin request blocked');
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
          throw new HttpError(415, 'Content-Type must be application/json');
        }
        const raw = await readBody(req);
        if (raw) {
          try {
            ctx.body = JSON.parse(raw);
          } catch {
            throw bad('invalid JSON');
          }
          if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) throw bad('body must be a JSON object');
        }
      }

      ctx.member = sessionMember(req);
      // API keys are only accepted on the read-only /api/v1 endpoints.
      if (pathname.startsWith('/api/v1/')) ctx.apiKey = apiKeyAuth(req);

      const result = await r.handler(ctx, res);
      if (res.writableEnded) return;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(result));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: status === 500 ? 'internal error' : e.message }));
    }
  };
}
