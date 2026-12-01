# 0006. Optional admin password, set only from the server

Date: 2026-12-01 · Status: Accepted (extends 0002)

## Context
Personal links (0002) work well for players, but the maintainer wants an easy way into the admin account in the early phase, e.g. from a new device, without finding the admin link first.

## Decision
- Admins can **optionally** log in with nickname + password. Players never can; they keep using links.
- The password is set **only from the server CLI** (`cli.js set-password "Nick" [--generate | --off]`). It's never set through the web API or `.env`, so setting one requires server (SSH) access.
- Strength: minimum 16 characters, at least 8 different characters, and common words and the admin's name rejected. `--generate` gives ~140 bits of randomness and is the recommended way.
- Storage: salted scrypt (N=32768, r=8, p=1), in a new `members.password_hash` column (migration v2).
- Login: rate limited to 5 per 15 min per IP and 30 per hour in total. Failures give the same error and take the same time (a dummy hash is checked when the name doesn't exist).
- A new password logs the admin out everywhere. Demoting an admin clears their password, and admins can turn a password off in the app.

## Consequences
- An easy, familiar login for admins, with a known risk: a password can be phished or reused. The 16-character minimum, generated passwords and rate limits reduce this.
- No password reset by email. Recovery is `create-admin` or `set-password` on the server.
- Revisit this if more than a couple of admins use passwords, or the app opens up to other teams. Two-factor login (TOTP) would then be the next step.
