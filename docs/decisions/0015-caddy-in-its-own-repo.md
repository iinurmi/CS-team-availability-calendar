# 0015. Caddy moves out of the calendar into its own repo (server-caddy)

Date: 2026-12-12 · Status: Accepted (supersedes 0012)

## Context
Since 0012 the calendar's Caddy was the front door for every app on the server (e.g. Ostoslista at `/ostoslista`). That tied the other apps to the calendar: updating or removing the calendar also restarted or removed their HTTPS, and any web-routing change had to be made in the calendar repo.

## Decision
- Caddy lives in its own small public repo, [server-caddy](https://github.com/iinurmi/server-caddy), cloned to `/opt/caddy` on the server. It owns ports 80/443, serves `DOMAIN` from its own `.env`, and imports `/opt/caddy-apps/*.caddy`. It contains no app names.
- The calendar is one app behind it, like the others. Its `app` service joins the shared `web` network as `calendar`. Its route file `/opt/caddy-apps/calendar.caddy` is a catch-all (`handle { reverse_proxy calendar:3000 }`), so the calendar keeps getting every visit that no other app claims.
- The calendar's `docker-compose.yml` no longer has a `caddy` service, and `deploy/Caddyfile` is removed. `DOMAIN` moves from the calendar's `.env` to `/opt/caddy/.env`.
- Existing certificates are copied from the old `calendar_caddy_data` volume to `shared_caddy_data`, so no new certificate is needed. The old volume is kept until the move has been confirmed to work, so it can be undone.

## Consequences
- Calendar updates no longer touch HTTPS or other apps. Adding an app is a route file plus a Caddy reload in `/opt/caddy`.
- Setting up the calendar on a new server is one extra step (clone server-caddy and set `DOMAIN`), also for people running the calendar on its own.
- Updating from v0.12 or older is a one-time move with ~30 s downtime (server-caddy README, "Moving from the calendar's built-in Caddy"). A plain `git pull && docker compose up -d` would leave the domain without HTTPS until server-caddy is started.
- The same-origin risk from 0012 is unchanged: only host trusted apps on the same domain, or give each app its own subdomain.
