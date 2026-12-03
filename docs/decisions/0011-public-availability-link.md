# 0011. Public availability link (no login, no names)

Date: 2026-12-03 · Status: Accepted

## Context
Opponents (and our own players without a login at hand) want to see when we can play, so scheduling a match doesn't need a long chat. Until now every page needed a login. The maintainer wants a simple read-only page that shows only *when* the team is available, never *who*.

## Decision
- An admin can turn on **one secret share link** for the team: `/p/<256-bit random token>` (Admin → Public availability link). **New link** replaces it (the old one stops working). **Turn off** removes it. It is off by default.
- The token is stored like login links (0007): a SHA-256 hash to check it, plus AES-GCM encrypted (key outside the database) so admins can show it again. Database migration v8 adds `team.public_hash`, `team.public_enc` and `team.public_week`.
- The page shows **one week**: the week an admin picks, or the current week ("Automatic"). If the picked week has passed, it falls back to the current week. Past days are left out.
- It shows only the start times where at least *players needed* (`min_players`) said yes, the same rule as the Team view. **No names, no counts, no "not answered".** The API (`GET /api/public/:token`) returns only dates and times, so nothing more can be read from it either.
- The token is valid only for the public page. It can't log anyone in and doesn't work as an API key.
- The page is a separate small file (`public.html` + `public.js`), so visitors never load the logged-in app. It's marked `noindex` for search engines.

## Consequences
- Anyone with the link can see the team's playable times for that week. That's the point, but the link can spread: if it does, press **New link**.
- Not a fully open address (like `/public`), because the repo is public and such an address could not be turned off.
- **Future (not done):** let an opponent pick a time and notify our Discord (e.g. a webhook). That's a public form that writes data and posts into Discord, so it needs its own decision covering spam and rate limits, what is stored, and how admins confirm or decline.
