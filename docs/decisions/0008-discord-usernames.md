# 0008. Discord username per member (not the Discord user ID)

Date: 2026-12-02 · Status: Accepted

## Context
The team organises matches in Discord. "Copy names" should produce text that pings the available players when pasted. Copying the calendar name with an "@" (e.g. `@Mahboy`) does not ping, because Discord matches the **unique username** (e.g. `_mahboy`), not the display name. Calendar names are chosen freely and often differ from the username.

## Decision
- Add an optional `members.discord_username` column (migration v5), stored lowercase, unique among members.
- Validate it with Discord's username rules: 2-32 characters, `a-z 0-9 _ .`, no `..`. A typed leading `@` is dropped.
- Members set their own in Profile (`PATCH /api/me`). Admins set anyone's (`PATCH /api/admin/members/:id`).
- Copy buttons write `@username` for members who have one and the plain name for the rest.
- The read-only API exposes a `discord_usernames` map (name → username) so bots can ping too. The calendar name stays the display name everywhere else.
- We store the **username, not the numeric Discord user ID**. Pasting `<@id>` would ping even more reliably, but getting the ID needs Discord's Developer Mode, which is too fiddly for players. Pasting `@username` pings in practice.

## Consequences
- Pings work for everyone who fills in their username. The admin member list shows who is missing one.
- If someone changes their Discord username, the app must be updated by hand.
- Discord usernames are not secret (anyone in a shared server can see them). They are shown to all logged-in members and to API key holders.
- If we ever add a Discord bot, switch to user IDs (the bot can look them up) and keep the username only for display.
