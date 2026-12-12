# Changelog

The key changes, newest first. Format: [Keep a Changelog](https://keepachangelog.com/). Versions: [SemVer](https://semver.org/).

How to write an entry:
- Add it under **Unreleased** in the same change (commit) as the code.
- Write for a teammate, not a programmer: what changed and why it matters.
- Mark anything that needs action when deploying with **⚠️ Deploy:**. Examples: a new `.env` setting, a database migration, everyone needing new login links.
- On release, rename **Unreleased** to the new version and date. Then add a fresh empty **Unreleased** section.

Sections to use: **Added**, **Changed**, **Fixed**, **Removed**, **Security**.

## [Unreleased]

## [0.18.2] – 2026-12-12

### Changed
- Team view: playable start times are now light green everywhere (tiles and the "Slots with 5+ players" list). Strong green is kept for an agreed match, without the extra outline.
- Team view: when a match is booked, the top of the page shows "Match this week: Sun 13.12. 20:30 · vs Rivals", and that day's other playable times are left out of the slot list.

## [0.18.1] – 2026-12-12

### Changed
- Team view: on a day with a booked match, the booked time is the strong green with an outline and bold time, and the other playable times turn light green. The day tag says "Match 20:30" instead of "Playable". Replaces the dark tile that looked like "not available".

## [0.18.0] – 2026-12-12

### Added
- Admin: "Add booking" in the Matches section, for a match agreed somewhere else (e.g. in Discord). Pick the opponent, date and any start time, e.g. 20:15. It shows as booked everywhere, like an accepted request.

### Changed
- Admin: "Match requests" is now called "Matches" and is always shown, also when the public link is off.
- Team view: a booked start time is shown as a dark tile, so it stands out. "Match booked" lines no longer repeat the request's note.

## [0.17.0] – 2026-12-12

### Added
- Match requests: other teams can tap a green time on the public link to request a match, with their team name, an optional contact and an optional note (e.g. "start at 20:15?"). "Suggest another time" sends a request that isn't tied to a listed time. The time then shows as "Requested", and as "Booked" once an admin accepts it. No names are shown publicly.
- Admin: a "Match requests" section at the top of Admin, with Accept, Decline, Copy contact and Cancel booking. The Admin tab shows how many requests are waiting, e.g. "Admin (2)".
- Team view: requested and booked matches show on their day ("Match requested: 20:00 vs Rivals"). Only admins see the contact.
- ⚠️ Deploy: database migration v10 adds a `match_requests` table. It runs by itself when the app starts; back up first as usual.

## [0.16.1] – 2026-12-12

### Changed
- Start times with enough players are now green instead of blue: on the public link, in the Team view's tiles, the "Slots with 5+ players" list and the "Playable" badge. Your own picked times in My times stay blue.
- The public link says when there are times ("We have a full team at the times below…") and marks those days "Available".

## [0.16.0] – 2026-12-12

### Changed
- The public availability link now shows the whole week as a calendar: days that have passed are greyed out as "Past", days with no times yet say so, and days without games say "No games". The line about the time zone is gone.
- `/api/public/<token>` now also returns days that have passed, marked `"past": true` and without times (see docs/API.md).

## [0.15.2] – 2026-12-12

### Changed
- Copy and Share are back for your own link in Profile, with a clear note to send it only to yourself (for example to your own phone or computer).

## [0.15.1] – 2026-12-12

### Changed
- Clearer hint under the Discord username field.

## [0.15.0] – 2026-12-12

### Changed
- Profile is now its own page instead of a panel above the calendar. Tapping any tab at the bottom leaves it, and the Profile link in the header turns blue while you're on it. Log out moved to the bottom of Profile.
- Your own login link in Profile is behind "Show my link", without Copy or Share buttons, so it isn't passed around by accident.
- Disconnecting Discord login sits under "More actions" in Profile and still needs a second tap.
- Admin → Members: your own row shows "(you)" and an "Edit in Profile" button instead of Edit name, Show link and Discord invite.

## [0.14.0] – 2026-12-12

### Added
- Dark mode: when a phone is set to dark mode, the calendar switches to dark colours automatically. It uses the same team palette (slate backgrounds, pale blue text, lighter orange for Away) and every text colour stays easy to read.

## [0.13.0] – 2026-12-12

### Changed
- **HTTPS moves out of the calendar into a shared setup of its own.** Caddy (the part that handles HTTPS and sends visitors to the right app) is now a separate small repo, [server-caddy](https://github.com/iinurmi/server-caddy), shared by every app on the server. Updating or removing the calendar no longer affects other apps such as Ostoslista. Players notice nothing: addresses, logins and data stay the same. See [decision 0015](docs/decisions/0015-caddy-in-its-own-repo.md). **⚠️ Deploy:** don't update with the usual command. Follow "Moving from the built-in Caddy" in [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md#moving-from-the-built-in-caddy-v012-or-older) (about 30 seconds of downtime, keeps the HTTPS certificates, can be undone).

## [0.12.0] – 2026-12-11

### Changed
- **New colours.** The app uses the team palette: dark slate text, a calmer blue for picked times and buttons, and soft blue-grey tones in the Team view (darker = more players). The background has a light blue-grey tint. Away is a muted terracotta, "Not filled" stays amber, and risky admin actions are red. All text still passes contrast checks.
- **New app icon** in the same colours. Phones that already added the app to the home screen may keep the old icon until it's added again.

## [0.11.3] – 2026-12-11

### Changed
- **Day buttons show what they do.** **Away** is now orange even before you tap it, so you can tell it marks the whole day. **Clear** is quieter grey text, set a little apart, because it wipes the day. **From–to** is unchanged.
- **Times you didn't pick look tappable.** On a day you've answered, the times you didn't pick are now white with grey text, instead of grey boxes that looked switched off.

## [0.11.2] – 2026-12-11

### Changed
- **Admin: adding a player is behind a button.** Under the member list, tap **Add new player** to open the form (Nickname, Role, **Add** / **Cancel**). It's hidden the rest of the time.

## [0.11.1] – 2026-12-11

### Changed
- **Admin: team settings are folded away.** The Team section shows a one-line summary (team name, players per match, time zone) with an **Edit** button. The form only opens when you need it, with **Save** and **Cancel**.
- **Clearer wording:** "Players needed" is now **Players needed for a match**, with a line under it: "A start time counts as playable when this many players are available."

## [0.11.0] – 2026-12-11

### Changed
- **Away is now one tap.** Tap **Away** and the day is marked straight away, with no "Mark as away" or "Cancel". A note box appears under it: type a note if you like, and it saves by itself. Tap **Away** again to undo it. Tapping a time (or using From–to) also switches the day back and closes the note.
- **The help text on My times is folded away** under **How it works**, so the week starts higher on the screen.
- **Admin: risky member actions are grouped.** Each member shows the everyday actions (**Edit name**, **Show link**, Discord invite). The ones that log someone out or change their access (Make admin/player, Password off, Disconnect Discord, New link, Deactivate, Delete) are under **More actions**, in red. **Deactivate** now asks for a second tap like the others.

## [0.10.0] – 2026-12-10

### Changed
- **New light look.** The calendar now has a light, calmer design: white cards, blue for times you can play, orange-red for Away. Time buttons are bigger (5 per row), and the Team view shows each time as a larger tile with the number of players, so it's easier to read on a phone. Admin, login and the shared availability page got the same look. See [decision 0014](docs/decisions/0014-light-design-and-away-button.md).
- **"Can't play" is now "Away".** Each day has three buttons: **From–to**, **Away** and **Clear**. To say you can't play a day, tap **Away** (the note is optional). The old ✕ button is gone, and **Clear** replaces ↺ and only shows when the day has an answer. **Rest of week: away** marks the week's unanswered days as away. Days you already marked with ✕ stay as they were.

## [0.9.0] – 2026-12-10

### Added
- **Mark a day as "Away".** In My times, tap **Away** on a day you know you can't play (a wedding, a trip). You can add a short note for yourself, but it's optional. Only you and admins see the note. The day turns red, and teammates see your name under **Away** in the Team view. Away players aren't counted as "not answered", so reminders skip them. Tapping a time on that day switches back to normal. See [decision 0013](docs/decisions/0013-away-days.md). The database updates itself on start (migration v9); no extra deploy steps.

## [0.8.0] – 2026-12-06

### Changed
- **Other apps can share the calendar's web address.** The calendar's Caddy (the part that handles HTTPS) can now also send traffic to other apps on the same server, e.g. `https://<domain>/ostoslista`, using small route files in `/opt/caddy-apps` on the server. The calendar itself works exactly as before, and login links stay the same. See [decision 0012](docs/decisions/0012-shared-caddy-for-other-apps.md). **⚠️ Deploy:** on the server, run `docker network create web; mkdir -p /opt/caddy-apps` before updating.

## [0.7.1] – 2026-12-03

### Changed
- **The admin password form is hidden from the login screen**, so players only see Discord login. Admins with a password open the login page with `?admin` at the end of the address (e.g. `…/cs-kalenteri/?admin`). Password login itself works as before.
- **Make player** now asks for a second tap ("Remove admin?") before taking away someone's admin rights, because it also removes their admin password. If you demote yourself, the app reloads as a player.

## [0.7.0] – 2026-12-03

### Added
- **Public availability link.** Admins can make a link (Admin → **Public availability link**) to share with other teams. It shows the start times in one week when enough players are available (the same rule as the Team view), without any names or player counts. Admins choose which week it shows, or leave it on **Automatic** (this week). **New link** stops the old one from working, and **Turn off** turns the link off. It's off until an admin creates it. See [decision 0011](docs/decisions/0011-public-availability-link.md). ⚠️ Deploy: adds a database migration (automatic; back up first).

## [0.6.0] – 2026-12-03

### Added
- **Log in with Discord (optional).** Tap **Profile → Connect Discord** once (log in with your link first). After that, **Log in with Discord** on the login screen works on any device, so you don't need to find your link. Your personal link keeps working too. Discord accounts can only be connected to existing members, so a stranger's Discord account can't get in. Connecting also keeps your Discord username for @mentions up to date. Admins can see who has connected Discord and disconnect anyone in Admin → Members. ⚠️ Deploy: adds a database migration (automatic; back up first). The feature stays off until you add `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` to `.env` on the server; see "Log in with Discord" in `docs/SELF-HOSTING.md`.
- **Discord invites.** Admins can send a player a one-time **Discord invite** (Admin → Members → *Discord invite*). Adding a new member creates one automatically. The player opens it, approves on Discord, and is logged in, with nothing else to keep. An invite works once and expires after 7 days. The personal link stays as a backup under **Show link**. ⚠️ Deploy: adds a second database migration (automatic; back up first).
- When Discord login is on, the login screen now says: Discord connected? Tap **Log in with Discord**. Not yet? Ask your admin for a Discord invite link. The personal-link instructions are shown only on servers without Discord login. (Personal links still work.)
- For testing on a laptop, `npm run dev` now reads settings from a `.env.local` file if there is one.

## [0.5.0] – 2026-12-03

### Changed
- **Logins last 1 year** instead of 180 days, so players don't need to log in again during or between seasons. This applies from your next login. Phones already logged in keep their old end date. If a phone is lost, an admin's **New link** for that player still logs out all their devices.

### Added
- A draft plan for an optional **Log in with Discord** ([decision 0009](docs/decisions/0009-discord-login.md), not built yet).

## [0.4.0] – 2026-12-03

### Changed
- **"Pick one" is now "From–to"** (My times). Tap **From–to**, then the first and the last time you can start, e.g. 19:00 and 20:00. Everything in between turns green and the rest of the day becomes "can't play". Tap the same time twice for just one time. The day then shows "19:00–20:00" (or "Only 19:00"). Picking separate single times one by one is no longer possible.

## [0.3.0] – 2026-12-02

### Added
- **Discord usernames.** Everyone can add their Discord username (the unique one, like `_mahboy`, not the display name) in **Profile**. Admins can add it for anyone with **Edit name** in Admin → Members, where you can also see who is still missing one. **Copy names** now copies `@_mahboy` so Discord really pings them; players without a username are copied as their plain name. ⚠️ Deploy: adds a database migration (automatic; back up first).
- The bot/AI API (`/api/v1/overview` and `/api/v1/reminders`) now includes `discord_usernames`, so bots can ping players too.

### Changed
- Admin → Members: **Rename** is now **Edit name** and covers both the name and the Discord username.

## [0.2.0] – 2026-12-02

### Added
- **Change your name:** tap **Profile** (top right) to change your own name, e.g. to your Discord username. Admins can rename anyone with **Rename** in Admin → Members. Admins who log in with a password must use the new name after renaming.
- **Active season.** Admins choose which season everyone sees (Admin → Seasons → *Active season*), or leave it on *Automatic*. Switching no longer requires deleting a season, and bots/AI follow the active season. ⚠️ Deploy: adds a database migration (automatic; back up first).
- **Jump to any week:** tap the week title (top or bottom) to pick from all weeks of the season. The calendar opens on the current week if the season is running, otherwise on its first week.
- **Copy names (Team view):** tap a time, then **Copy names** to copy who's available, ready to paste in the team chat. Names are copied as `@Name` so Discord can ping them (works best when the name matches the Discord username). A typed leading `@` in a name is dropped, so you never get `@@`.
- **"No times available this week"** box in the Team view: everyone without a single available time that week (not answered or can't play), with a **Copy** button (also copies `@Name`).
- **Week navigation at the bottom too** (My times and Team). After filling in a week, go straight to the next one without scrolling up. Switching weeks jumps to the start of the new week.
- **See login links again.** Players tap **Profile** in the header to see their own link, e.g. to log in on a new phone. Admins can **Show link** for any member. Links are stored encrypted, with the key kept outside the database (`data/link.key`, created automatically). Links made before this version can't be shown, and the app offers to create a new one. ⚠️ Deploy: adds a database migration (automatic; back up first). A key file appears in `data/`, so keep the data folder private.
- **Admin password login (optional).** Admins can log in with nickname + password as well as their link. The password is set on the server with `set-password "Nick" --generate` and saved in a password manager. It needs at least 16 characters, is stored as a slow scrypt hash, and login attempts are rate limited. ⚠️ Deploy: this adds a database migration (runs automatically on start; back up first).
- **Log out** button in the header.
- The app can now run under a path, e.g. `https://example.fi/cs-kalenteri`, as well as on its own subdomain. Put the path in `BASE_URL`. ⚠️ Deploy: set `BASE_URL` to the final address before inviting players, because changing it later means sending everyone new login links.

### Fixed
- Admin password login failed when the generated password was copied from the terminal. Double-clicking selected only part of it, because of the dashes. Generated passwords are now 24 letters and digits with no dashes, and spaces copied at either end are ignored.
- The bottom tabs no longer show on the login screen.
- HEAD requests (used by uptime monitors such as UptimeRobot) now get the same answer as a normal page load, instead of "404 not found".

### Changed
- **Self-hosting guide** (`docs/SELF-HOSTING.md`, replaces `docs/DEPLOY-HETZNER.md`): 11 numbered steps from buying a domain to backups, plus first steps in the app, restoring backups, moving servers and a troubleshooting table based on the real first deployment. The README has a short summary.
- GitHub Actions now use `actions/checkout@v5` and `actions/setup-node@v5`, which removes the Node 20 deprecation warning.
- Deploy guide rewritten for first-time server users. It covers SSH key setup, 2026 prices, testing the server before the domain is active (step 3a), checking DNS, and a backup before every update.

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
