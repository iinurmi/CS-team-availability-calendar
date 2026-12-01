// Authentication primitives.
// - Players log in with a personal secret link (/l/<token>). Only a SHA-256 hash of the token is stored.
// - Opening the link creates a session cookie (HttpOnly, SameSite=Lax, Secure in production).
// - Bots/AI use read-only API keys sent as "Authorization: Bearer <key>". Also stored hashed.
import crypto from 'node:crypto';

export const SESSION_COOKIE = 'cs_session';
export const SESSION_DAYS = 180;

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(value, { secure, maxAgeSec, path = '/' }) {
  return [
    `${SESSION_COOKIE}=${value}`,
    `Path=${path}`,
    'HttpOnly',
    'SameSite=Lax',
    secure ? 'Secure' : '',
    `Max-Age=${maxAgeSec}`,
  ]
    .filter(Boolean)
    .join('; ');
}

/** Very small fixed-window rate limiter, in memory (fine for a single server). */
export function rateLimiter({ windowMs, max }) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    let e = hits.get(key);
    if (!e || now > e.reset) {
      e = { count: 0, reset: now + windowMs };
      hits.set(key, e);
    }
    e.count++;
    if (hits.size > 10000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    return e.count <= max;
  };
}
