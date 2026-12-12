# Decision records

Short notes on **why** the project is built the way it is, so nobody (human or AI) undoes a choice without knowing the reason.

- One file per decision: `NNNN-short-title.md`, numbered in order.
- Don't edit old decisions. If one changes, write a new record that replaces it and mark the old one **Superseded by NNNN**.
- Write one when a choice is hard to reverse or someone would reasonably ask "why not X?" Examples: changing how login works, the database, the hosting, or the data model.

| # | Decision | Status |
|---|---|---|
| [0001](0001-zero-dependencies.md) | Plain Node.js with zero npm dependencies | Accepted |
| [0002](0002-personal-login-links.md) | Personal secret links instead of passwords | Accepted |
| [0003](0003-start-times-model.md) | Availability = match start times, stored per slot | Accepted |
| [0004](0004-sqlite-single-file.md) | SQLite in one file, self-hosted with Docker | Accepted |
| [0005](0005-sub-path-hosting.md) | The app can be hosted under a sub-path | Accepted |
| [0006](0006-admin-password.md) | Optional admin password, set only from the server | Accepted |
| [0007](0007-viewable-links.md) | Login links can be viewed again (stored encrypted) | Accepted |
| [0008](0008-discord-usernames.md) | Discord username per member (not the Discord user ID) | Accepted |
| [0009](0009-discord-login.md) | Optional "Log in with Discord" | Accepted |
| [0010](0010-discord-invites.md) | One-time Discord invites; Discord becomes the main login | Accepted |
| [0011](0011-public-availability-link.md) | Public availability link (no login, no names) | Accepted |
| [0012](0012-shared-caddy-for-other-apps.md) | The calendar's Caddy can route other apps on the same domain | Superseded by 0015 |
| [0013](0013-away-days.md) | "Away" days, stored separately from availability | Accepted |
| [0014](0014-light-design-and-away-button.md) | Light design, and Away replaces the "Can't play" button | Accepted (amends 0013) |
| [0015](0015-caddy-in-its-own-repo.md) | Caddy moves out of the calendar into its own repo (server-caddy) | Accepted |
| [0016](0016-match-requests.md) | Opponents can request a match time from the public link | Accepted |

Template:

```markdown
# NNNN. Title

Date: YYYY-MM-DD · Status: Accepted

## Context
What problem or question made us decide?

## Decision
What we chose.

## Consequences
What gets easier, what gets harder, what would make us revisit it.
```
