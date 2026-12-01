# Security

## Model

| Who | How they authenticate | What they can do |
|---|---|---|
| Anonymous | – | Nothing except the login page and `/healthz` |
| Player | Personal link → session cookie | Read the team calendar, edit **only their own** future availability |
| Admin | Personal link → session cookie | Everything: members, seasons, team settings, API keys, edit anyone |
| Bot / AI | `Authorization: Bearer <api key>` | **Read-only** `/api/v1/*` only |

## Protections in place

- Login links, session ids and API keys are 256-bit random values. Only their SHA-256 **hashes** are stored.
- Session cookie: `HttpOnly`, `SameSite=Lax`, and `Secure` when served over HTTPS.
- CSRF: state changes must be `application/json` and same-origin (`Origin` checked).
- Rate limiting on login links and API keys (per IP).
- Strict Content-Security-Policy (no inline scripts), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer` (so login links don't leak), HSTS over HTTPS.
- All SQL uses prepared statements. All user text goes into the page with `textContent` (no HTML injection).
- Input validation on dates, times, names and body size (64 KB max).
- Static files are served from a fixed whitelist (no path traversal).
- Deactivating a member or making a new link kills their sessions immediately. The last admin can't be removed.
- The Docker container runs as a non-root user with a read-only filesystem and no Linux capabilities.
- Zero npm dependencies, so there is no supply chain to compromise.

These are covered by automated tests in `test/security.test.js` (`npm test`). The tests also run on GitHub Actions on every push.

## Operating it safely

- Send login links **privately** (DM, not a public channel). Treat them like passwords.
- Never commit `.env` or `data/` (both are in `.gitignore`).
- Keep the server updated (`apt upgrade`), and allow only ports 22, 80 and 443 in the firewall.
- Take regular backups of `data/` (see the deploy guide).

## Reporting a problem

Please open a private security advisory on GitHub (Security → Report a vulnerability) instead of a public issue.
