# 0009. Optional "Log in with Discord"

Date: 2026-12-03 · Status: Accepted (extends 0002, builds on 0008)

## Context
Players log in with personal links (0002). Links are strong and one tap, but they get lost, and moving to a new phone means finding the link again. We considered player passwords and rejected them. People reuse passwords, forgotten passwords need email resets (more personal data and an email service), and every player account would need guessing protection.

Logging in through a provider the players already use avoids those problems. Discord, Google or Facebook checks the password and two-step login on its own page, and this app never sees the password. **Discord** fits best: every player uses it for the team, and members already store their Discord username (0008). We rejected Google because not everyone wants to link a Google account to a gaming tool. We rejected Facebook because Meta's app review is heavy, few gamers use it, and players worry about privacy.

## Decision
**Discord is an optional, extra way to log in. Links stay and keep working.**

How it works for a player:
1. Log in once with the link as today.
2. In **Profile**, tap **Connect Discord**, approve on Discord's page, and return to the app.
3. From then on, **Log in with Discord** on the login screen is enough, on any device.

The rules:
- **No new accounts from Discord.** Logging in with a Discord account that isn't connected to a member gives the message "connect Discord in Profile first". Only admins add members, as today.
- **The feature is off unless configured.** It turns on only when `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` are set in `.env` on the server. Without them the button is hidden and the routes return 404.
- **Minimum data.** We ask Discord only for `identify` (user ID and username), never email, servers or messages. We store only the numeric Discord user ID. Discord's access token is used once to read the profile and then thrown away.
- **The username stays up to date.** Each Discord login refreshes `discord_username` (0008), so @mentions keep working after a username change.
- **Admins** can also use Discord login. Their admin rights then depend on their Discord account's security, so the Profile screen recommends turning on two-step login in Discord.
- **Disconnecting:** members can disconnect in Profile, and admins can disconnect anyone in Admin → Members. Deactivating a member blocks every way they log in, as today.

Technical outline (zero dependencies, built-in `fetch`):
- Standard OAuth2 "authorization code" flow with `state` and PKCE (S256), the current best practice.
- Routes:
  - `GET /auth/discord/start?mode=login|connect` saves a random `state`, the PKCE verifier, the mode and (for connect) the member ID on the server for 10 minutes. It sets a short HttpOnly, SameSite=Lax cookie with the state and redirects to Discord.
  - `GET /auth/discord/callback` checks that the cookie matches `state`, which is single-use. It exchanges the code with the secret and verifier, then reads `GET /users/@me`. After that it either logs the member in or connects the Discord account to the logged-in member, which must be the same member who started.
  - `DELETE /api/me/discord` disconnects your own account. Admins use `DELETE /api/admin/members/:id/discord`. `GET /api/auth/options` (public) tells the login screen whether the feature is on.
- Return address: `${BASE_URL}/auth/discord/callback`, which works under the sub-path (0005). It must be registered in the Discord developer portal exactly.
- Database: **migration v6** adds `members.discord_id TEXT UNIQUE` (NULL means not connected).
- Callbacks use the existing login rate limit. Codes, tokens and the secret are never logged.
- The Discord base URL can be changed in config, so tests can point it at a fake local server.

## Consequences
- Players get an easy, familiar login on any device, and the app still holds no passwords. Links remain the fallback, so a Discord outage or a lost Discord account locks no one out.
- For the first time, the server makes **outbound requests** to `discord.com`. It must be able to reach it, which Docker on Hetzner can by default.
- The client secret goes in `.env` on the server. It's a real secret: never commit it, and reset it in the Discord portal if it leaks.
- Anyone who takes over a player's Discord account can log in as that player. That is the same risk as a leaked link, and the fix is the same: disconnect it.
- Revisit this if we add a Discord bot. Its user IDs can then drive @mentions directly (see 0008).

## Work involved (estimate 1–2 days)
1. Migration v6, config (`DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, base URL) and `.env.example` entries without values.
2. The routes above in `src/app.js`, plus small helpers (PKCE, state store) in `src/auth.js`.
3. Frontend: a **Log in with Discord** button on the login screen (only when enabled) and **Connect / Disconnect Discord** in Profile. Uses relative URLs and no `innerHTML`, and needs to work at 375px.
4. Tests in `test/security.test.js`, using a fake Discord server:
   - feature off returns 404
   - wrong or missing `state` is rejected
   - a reused `state` is rejected
   - an unknown Discord account gets no session
   - connecting while logged out returns 401
   - connecting a Discord account already used by another member returns 409
   - a deactivated member can't log in
   - disconnecting works for the member themself and for an admin, while another player gets 403
5. Docs:
   - README
   - click-by-click Discord app setup in `docs/SELF-HOSTING.md`
   - CHANGELOG entry with **⚠️ Deploy:** set the two `.env` values, plus the migration
   - set this record to Accepted
6. One-time setup by the maintainer:
   - create an application at discord.com/developers/applications
   - under OAuth2, copy the Client ID and reset/copy the Client Secret
   - add the redirect `https://<domain>/cs-kalenteri/auth/discord/callback`
   - put both values in the server's `.env` and restart

## Answered questions (maintainer, 2026-12-03)
- **Admins may use Discord login too.** Profile recommends turning on two-step login in Discord.
- **Personal links keep working after Discord is connected**, as a fallback. An admin can still make a new link to stop the old one working.
