# 0010. One-time Discord invites; Discord becomes the main login

Date: 2026-12-03 · Status: Accepted (extends 0009)

## Context
With 0009, a new player first had to open their personal link, then find **Profile → Connect Discord**. The maintainer wants a simpler flow for admins: send one link, and the player connects Discord from it. In the long run, the maintainer wants Discord to be the main way to log in and to retire personal links. For now, links stay as a backup for anyone who can't use Discord.

## Decision
- Admins can make a **one-time Discord invite** for a member (Admin → Members → **Discord invite**). When Discord login is on, adding a new member also creates one, shown right away. The personal link is still created and stays available under **Show link**.
- The invite address is `/i/<256-bit random token>`. Opening it goes straight to Discord. On return, the Discord account is connected to that member and they are logged in.
- **Single use, 7 days.** Only a SHA-256 hash and the expiry time are stored. A new invite replaces the old one. Deactivated members can't get or use invites.
- The invite is **used up only on success**. Link previews (WhatsApp, Discord) and a cancelled Discord step don't burn it.
- On return, the invite is checked again: same invite, not expired, member still active. A Discord account already connected to another member is refused.
- Without Discord login turned on, invites can't be made and `/i/...` shows "invite not valid".

## Consequences
- The admin workflow becomes: add member → send the invite → the player is in with Discord, with no link to keep.
- An invite works like a password until it is used or expires: whoever opens it first can connect *their* Discord to that member. Send it privately. If it went to the wrong person, make a new invite and disconnect the wrong Discord account in Admin → Members.
- **Future (not done):** retire personal links once everyone uses Discord. That needs its own decision, covering what happens to people without Discord, how admins get in if Discord is down (admin password, 0006), and removing `/l/` links and their stored tokens.
