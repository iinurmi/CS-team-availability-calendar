# Changelog

The key changes, newest first. Format: [Keep a Changelog](https://keepachangelog.com/). Versions: [SemVer](https://semver.org/).

How to write an entry:
- Add it under **Unreleased** in the same change (commit) as the code.
- Write for a teammate, not a programmer: what changed and why it matters.
- Mark anything that needs action when deploying with **⚠️ Deploy:**. Examples: a new `.env` setting, a database migration, everyone needing new login links.
- On release, rename **Unreleased** to the new version and date. Then add a fresh empty **Unreleased** section.

Sections to use: **Added**, **Changed**, **Fixed**, **Removed**, **Security**.

## [Unreleased]

### Changed
- GitHub Actions now use `actions/checkout@v5` and `actions/setup-node@v5`, which removes the Node 20 deprecation warning.

## [0.1.0] – 2026-12-01

First version, replacing the Google Sheets calendar.

### Added
- **My times:** mobile view to mark your availability per week. Tap the earliest start time that works and later times fill in. "Pick one" chooses single times. There are also "can't play", clear day, copy last week, and "rest of week: can't play".
- **Team view:** heat map per day showing how many players are available for each start time (full `HH:MM` labels). Tap a slot to see names. Also shows who hasn't answered and the week's slots with enough players.
- **Admin:** add, deactivate and delete members, make admins, create personal login links, set the team name and players needed. Seasons have dates (max 200 days), game days and start times. Admins can edit availability on a player's behalf.
- **Read-only API for bots and AI:** `/api/v1/overview` and `/api/v1/reminders` with API keys.
- Docker and Caddy setup for Hetzner, with a local Docker smoke test (`npm run docker:test`). GitHub Actions run the tests and the Docker check on every push.
- CLI: `create-admin`, `seed-demo`, `backup`.

### Security
- Login with a personal secret link → HttpOnly session cookie. Tokens and keys are stored only as hashes.
- CSRF protection (same-origin JSON only), rate limiting, strict CSP and security headers.
- Non-root, read-only Docker container. Zero npm dependencies.
- 29 automated security and logic tests (`npm test`).
