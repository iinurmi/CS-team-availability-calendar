# 0005. The app can be hosted under a sub-path

Date: 2026-12-01 · Status: Accepted

## Context
The maintainer wants the calendar at `https://<domain>/cs-kalenteri` instead of its own subdomain. Until now the app assumed it lived at `/`.

## Decision
- The path is taken from `BASE_URL` (e.g. `https://example.fi/cs-kalenteri`). There's no separate setting. With no path in `BASE_URL`, the app works at `/` as before.
- The server strips the prefix before routing. `/` and the bare prefix redirect to `<prefix>/`, and anything else outside the prefix is a 404. `/healthz` always stays at the root, for Docker.
- The session cookie uses `Path=<prefix>`.
- The frontend uses only relative URLs, and API calls go through `appUrl()`. A test enforces this.
- Caddy forwards the whole domain to the app, so the Caddyfile is unchanged.

## Consequences
- Switching between subdomain and path hosting is a settings change. Existing login links stop working if `BASE_URL` changes, so admins must send new ones.
- On a sub-path, the calendar shares the browser origin with everything else on that domain. Anything hosted later on the same domain could make requests as a logged-in calendar user. Only host trusted content there, or move the calendar to a subdomain.
- To serve other content on the same domain later, add `handle` blocks to the Caddyfile (`handle /cs-kalenteri*` → app, and the rest elsewhere).
