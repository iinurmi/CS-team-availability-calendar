# 0002. Personal secret links instead of passwords

Date: 2026-12-01 · Status: Accepted (link storage changed by 0007)

## Context
Players mostly use phones and won't create accounts or remember passwords for a team calendar. A shared team PIN would let anyone edit anyone.

## Decision
Each member has a personal link `/l/<256-bit random token>`. Opening it creates a 180-day HttpOnly session cookie. Only SHA-256 hashes of tokens are stored. Admins can make a new link, which invalidates the old link and all sessions. Bots use separate read-only API keys.

## Consequences
- Login is one tap, and works well with "Add to Home Screen".
- The link works like a password: it must be sent privately. If the domain (`BASE_URL`) changes, everyone needs a new link.
- Revisit this (e.g. Discord login) if the team grows or the app is opened to other teams.
