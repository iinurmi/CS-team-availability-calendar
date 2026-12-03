# Security

## Model

| Who | How they authenticate | What they can do |
|---|---|---|
| Anonymous | – | Nothing except the login page and `/healthz` |
| Player | Personal link, **or** Discord (optional) → session cookie | Read the team calendar, edit **only their own** future availability |
| Admin | Personal link, **or** nickname + password (optional), **or** Discord (optional) → session cookie | Everything: members, seasons, team settings, API keys, edit anyone |
| Bot / AI | `Authorization: Bearer <api key>` | **Read-only** `/api/v1/*` only |

## Protections in place

- Login links, session ids and API keys are 256-bit random values. Logins are checked against SHA-256 **hashes**. Session ids and API keys are stored only as hashes.
- **Login links can be shown again.** A member can see their own link, and admins can see everyone's.
  - For this, the link token is also stored **encrypted** (AES-256-GCM).
  - The key is kept **outside the database**: in `LINK_KEY` (env), or else `data/link.key`, created automatically and readable only by the app user.
  - A copy of the database or its backups alone reveals no links.
  - Someone with full server access (database + key) could read them. That's accepted for this app; see `docs/decisions/0007-viewable-links.md`.
- Session cookie: `HttpOnly`, `SameSite=Lax`, and `Secure` when served over HTTPS. It lasts 1 year, so a lost phone stays logged in that long unless an admin deactivates the member or makes a **New link** for them, which logs out every device.
- CSRF: state changes must be `application/json` and same-origin (`Origin` checked).
- Rate limiting on login links and API keys (per IP).
- **Admin passwords** (optional):
  - Only admins can have one. It can only be **set on the server** (`cli.js set-password`), never through the web app or `.env`.
  - Minimum 16 characters, with common words and the admin's own name rejected. `--generate` creates a ~140-bit random password.
  - Stored as a salted **scrypt** hash (deliberately slow, about 150 ms per check).
  - Login is limited to 5 attempts per 15 min per address, plus 30 per hour in total.
  - Every failure gives the same error and takes the same time, whether the name exists or not.
  - Setting a new password logs that admin out everywhere. Demoting an admin removes their password, and any admin can turn a password off in the app.
- **Log in with Discord** (optional, off unless `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` are set; see `docs/decisions/0009-discord-login.md`):
  - Standard OAuth2 code flow with a single-use, 10-minute `state` bound to a browser cookie, plus PKCE (S256). This stops forged or replayed logins.
  - Asks Discord only for `identify` (ID and username), never email. Discord's access token is used once and thrown away. Only the numeric Discord ID is stored.
  - Discord accounts can only be **connected** by a logged-in member to their own account, or through a **one-time invite** an admin made for that member. An unknown Discord account never gets in and never creates a member. One Discord account can be connected to only one member.
  - Invites (`/i/<256-bit token>`, see `docs/decisions/0010-discord-invites.md`) are stored only as a hash, work once, expire after 7 days, and are replaced by a newer invite. They are used up only when connecting succeeds, so link previews don't burn them. They are checked again on return from Discord. An invite works like a password until it's used, so send it privately.
  - Members can disconnect their own Discord, and admins anyone's. Deactivated members can't log in this way either.
  - The client secret lives only in `.env` on the server. Codes, tokens and the secret are never logged.
- Strict Content-Security-Policy (no inline scripts), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer` (so login links don't leak), HSTS over HTTPS.
- All SQL uses prepared statements. All user text goes into the page with `textContent` (no HTML injection).
- Input validation on dates, times, names and body size (64 KB max).
- Static files are served from a fixed whitelist (no path traversal).
- Deactivating a member, or an admin making a **New link**, kills their sessions immediately. A player making their own new link keeps their current devices logged in. The last admin can't be removed.
- The Docker container runs as a non-root user with a read-only filesystem and no Linux capabilities.
- Zero npm dependencies, so there is no supply chain to compromise.

These are covered by automated tests in `test/` (`npm test`), mainly `security.test.js`, `password.test.js` and `discord.test.js`. The tests also run on GitHub Actions on every push.

## Operating it safely

- Send login links **privately** (DM, not a public channel). Treat them like passwords.
- For admin passwords, use `--generate` and keep the result in a password manager. If you think a password leaked, run `set-password` again (or `--off`).
- Protect the accounts around the app too: your domain registrar (DNS) and Hetzner account should have strong passwords and two-factor login.
- Never commit `.env` or `data/` (both are in `.gitignore`). `data/link.key` is the key for viewable links: keep it on the server, and don't copy it next to your off-server backups.
- Keep the server updated (`apt upgrade`), and allow only ports 22, 80 and 443 in the firewall.
- Take regular backups of `data/` (see the deploy guide).

## Reporting a problem

Please open a private security advisory on GitHub (Security → Report a vulnerability) instead of a public issue.
