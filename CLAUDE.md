# CS Team Calendar: project guide for Claude

A mobile-first availability calendar for a CS2 team. Public GitHub repo, self-hosted (Hetzner + Docker). The maintainer is not a full-time developer, so explain changes in plain language and keep steps safe and click-by-click.

## Stack (see docs/decisions/ for why)
- Node.js 22, **zero npm dependencies**: `node:http`, `node:sqlite`, `node:test`. Don't add packages without a new decision record.
- `src/app.js` has routes, auth and authorization. `src/logic.js` has pure date, validation and overview helpers. `src/db.js` has the schema and migrations. `src/cli.js` has admin commands.
- `public/` is plain JS and CSS, with no build step. Put user data into the DOM only via `textContent` (never `innerHTML`). The CSP forbids inline scripts and styles.
- The app may run under a sub-path (`BASE_URL=https://x.fi/cs-kalenteri`). In the frontend, never use root-absolute URLs (`"/..."`): use relative links, and send API calls through `api()` / `appUrl()`.
- Don't use `window.confirm()`, because in-app browsers block it. Use `confirmButton()` in `public/app.js`.

## Commands
- `npm run dev`: local server with auto-reload, at http://localhost:3000
- `npm test`: security and logic tests (must pass before every commit)
- `npm run docker:test`: builds and checks the production image (needs Docker Desktop)
- `npm run create-admin -- "Nick"` / `npm run set-password -- "Nick" --generate` / `npm run seed-demo` / `npm run backup`

## Workflow for every change
1. Make the change. Keep the UI usable at phone width (375px).
2. **Tests:**
   - A new or changed API endpoint needs a test in `test/security.test.js` covering anonymous (401), player (403 where relevant) and admin access.
   - Logic changes need tests in `test/logic.test.js`.
3. Run `npm test`. For UI changes, also check in the browser at mobile size.
   - If `public/` changed, run the **unslop-ui** skill with `--plan` on the changed files only. Show the user its list of suggestions and apply only what they approve. Its suggestions are a matter of taste, so it is never a blocker. Icon buttons with an `aria-label` (✕, ↺, ⧉) are real controls: keep them. For a full pass over all of `public/` (e.g. after a redesign), use `--surface --plan`, and only when the user asks.
4. **Add a line to `CHANGELOG.md` under Unreleased**, in plain language. Mark anything needed at deploy time with **⚠️ Deploy:**.
5. If the change is hard to reverse or changes a past choice (auth, database, hosting, data model), **add a decision record** in `docs/decisions/`.
6. Update `docs/API.md` if `/api/v1` responses change, since bots and AI depend on it.
7. Commit only when the user asks.

When the user wants to publish a version or update the server, use the **release** skill (`.claude/skills/release/`).

**After every push to GitHub:** remind the user that the live server is not updated yet, and give the update command to run on the server (back up first):

```bash
cd /opt/calendar && docker compose exec -T app node --disable-warning=ExperimentalWarning src/cli.js backup && git pull && docker compose up -d --build
```

Skip the reminder only for pushes that change nothing the server runs (docs, tests), and say so.

## Rules that must not break
- Players may only edit **their own** availability, and only for today and later. Admins can edit anyone.
- API keys are **read-only** and only valid on `/api/v1/*`.
- Admin passwords can only be set from the server CLI (never via the web API or `.env`), only for admins, and are stored as scrypt hashes.
- Session ids and API keys are stored only as hashes. Login link tokens are stored as a hash (for login) **and** AES-GCM encrypted with a key outside the database (`src/linkcrypto.js`), so they can be shown again to their owner and admins only. Never log tokens, keys or passwords.
- Database changes go into a **new** migration at the end of `MIGRATIONS` in `src/db.js`. Never edit an old one.
- Never commit `data/`, `.env` or real player data. The repo is public.
- Times are match **start times**, shown as `HH:MM` everywhere.
