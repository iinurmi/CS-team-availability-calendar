# 0012. The calendar's Caddy can route other apps on the same domain

Date: 2026-12-06 · Status: Superseded by [0015](0015-caddy-in-its-own-repo.md)

## Context
The maintainer wants a second app (Ostoslista, a shared grocery list) on the same server and domain, at `https://<domain>/ostoslista`. Only one program can own ports 80/443, and the calendar's Caddy already does. Decision 0005 noted that other content on the domain would need extra `handle` blocks.

## Decision
- The calendar's Caddy stays the single front door. Its Caddyfile imports route files from `/opt/caddy-apps/*.caddy` on the server (mounted read-only into the Caddy container), then sends everything else to the calendar.
- Each extra app runs as its own Docker Compose project and joins a shared external Docker network called `web`. Its route file looks like `handle /ostoslista* { reverse_proxy ostoslista:3000 }`.
- An empty `/opt/caddy-apps` is fine: Caddy only logs a warning and serves the calendar as before.
- The calendar's own routes, data and login links don't change.

## Consequences
- Adding or removing another app is a file in `/opt/caddy-apps` plus `docker compose restart caddy` in `/opt/calendar`. No calendar code changes.
- The server needs `docker network create web` and `mkdir -p /opt/caddy-apps` once before updating, or `docker compose up` stops with "network web … not found".
- Same-origin risk from 0005 now applies for real: a page under `/ostoslista` runs on the same browser origin as the calendar and could call the calendar's API as a logged-in user. Only host apps you trust and maintain yourself. If that changes, move apps to their own subdomains (Caddy can do that from the same route files).
- If the calendar's Caddy is down, every app on the domain is down.
