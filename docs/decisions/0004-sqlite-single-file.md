# 0004. SQLite in one file, self-hosted with Docker

Date: 2026-12-01 · Status: Accepted

## Context
The app should start on Hetzner and be easy to move to another server later, without a separate database server or a cloud vendor account.

## Decision
- All data lives in `data/calendar.db` (SQLite, WAL mode).
- The schema is versioned with `PRAGMA user_version` migrations in `src/db.js`, applied automatically on start.
- Production runs as one Docker container behind Caddy, which handles automatic HTTPS. All configuration comes from environment variables.

## Consequences
- Backup and moving servers both mean copying one folder. `npm run backup` makes a consistent copy.
- There is one app instance. The in-memory rate limiter assumes this, which is fine for a team-sized app.
- **Never edit an old migration.** Always add a new one at the end of the list, and note it in the CHANGELOG with **⚠️ Deploy:**.
