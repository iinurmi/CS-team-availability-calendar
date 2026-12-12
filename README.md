# CS Team Calendar

A mobile-first availability calendar for a Counter-Strike team. Players mark which **match start times** work for them, and the team sees right away which slots have enough players.

- **Fast on a phone:** tap the earliest start time that works and the later times fill in automatically. Use "Pick one" to choose single times (for example 18–19 works, 20 doesn't).
- **Team view:** a heat map per day with player counts, who is available, who hasn't answered yet, and the best slots of the week.
- **Admin:** add, deactivate and delete members, send personal login links, create and edit seasons (dates, game days, start times), set how many players are needed.
- **AI / bot ready:** a read-only JSON API with API keys (`/api/v1/overview`, `/api/v1/reminders`) for reminder bots or an AI assistant.
- **Zero dependencies:** Node.js 22 standard library only (built-in SQLite). Nothing to `npm install`, small attack surface.
- **Easy to move:** everything is in one file, `data/calendar.db`. To move to a new server, copy that file.

## Host your own (summary)

Full step-by-step guide, with troubleshooting: **[docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)**. About 45 minutes, ~€6/month.

1. **Get a domain**, and decide the address: `https://yourteam.fi/cs-kalenteri` or `https://cal.yourteam.fi`.
2. **Create a small Linux server** (e.g. Hetzner, Ubuntu 24.04) with your SSH key, and a firewall allowing ports 22, 80 and 443.
3. **On the server:** install Docker, then:

   ```bash
   git clone https://github.com/iinurmi/CS-team-availability-calendar.git /opt/calendar && cd /opt/calendar
   printf 'BASE_URL=https://yourteam.fi/cs-kalenteri\nDOMAIN=yourteam.fi\n' > .env && mkdir -p data && chown 1000:1000 data
   ```

4. **Point the domain** (DNS A record) to the server's IP.
5. **Start it:** `docker compose up -d --build`. HTTPS is set up automatically.
6. **Create your admin:** `docker compose exec app node src/cli.js create-admin "YourNick"`, open the printed link, then add your season and players in the **Admin** tab.
7. **Turn on daily backups** (one command, in the guide).

## Run on your laptop

Requires Node.js 22.13 or newer (`node -v`).

```bash
npm run seed-demo              # optional: demo season + 7 fake players
npm run create-admin -- "YourNick"   # prints YOUR personal login link
npm start                      # http://localhost:3000
```

Open the printed link. It logs you in and sends you to the calendar. Add your teammates in the **Admin** tab; each one gets their own link.

To use it from your phone on the same Wi-Fi: `HOST=0.0.0.0 BASE_URL=http://<laptop-ip>:3000 npm start`, then create links again so they contain that address.

```bash
npm test        # security + logic tests
npm run backup  # consistent copy of the database to data/backups/
```

## How login works

Every member has a **personal secret link** (`/l/<random token>`). Opening it sets a secure session cookie for 1 year. Tip: on your phone, open the link and then choose "Add to Home Screen".

- **See a link again:** players tap **My link** in the header; admins use **Show link** next to any member. Links made before v0.2 can't be shown, so make a new one once.
- Lost phone or leaked link: Admin → **New link**. The old link and all existing sessions stop working.
- Player leaves: **Deactivate** (history kept) or **Delete** (all their data removed).

**Admin password (optional):** admins can also log in with nickname + password. The form is hidden from players: open the login page with `?admin` at the end of the address (e.g. `https://example.fi/cs-kalenteri/?admin`). Set it on the server; the generated password is shown once, so save it in your password manager:

```bash
npm run set-password -- "YourNick" --generate     # or without --generate to type your own (min 16 chars)
npm run set-password -- "YourNick" --off          # turn it off
```

In Docker: `docker compose exec app node src/cli.js set-password "YourNick" --generate`.

**Log in with Discord (optional):** when the server has `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` set (see [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md#log-in-with-discord-optional)), admins can send a one-time **Discord invite** (Admin → Members). The player opens it, approves on Discord, and from then on uses **Log in with Discord** on any device. Members already logged in can also use **Profile → Connect Discord**. Discord accounts are only connected to existing members; an unknown Discord account can't get in. Personal links keep working. Admins can disconnect anyone's Discord in Admin → Members.

To try it on your laptop, put the two values in a file called `.env.local` in the project folder (never committed); `npm run dev` reads it.

## Seasons

Admin → Seasons → **New season**. Pick start and end dates (max 200 days), game days and start times. Seasons can't overlap. You can edit dates and times at any point. Answers for times you remove stay hidden in the database.

**Active season:** Admin → Seasons → *Active season* chooses what everyone sees, and what bots read. **Automatic** (default) picks the season running today, or the next one coming. Pick a season to switch everyone to it, e.g. to start filling in next season early, with no need to delete the old one.

**Weeks:** the calendar opens on the current week while a season is running, otherwise on the season's first week. Tap the week title (top or bottom) to jump to any week.

**Team view tools:** tap a time to see who's available, then **Copy names**. The *No times available this week* box lists everyone with no available time that week (not answered, or can't play), with a **Copy** button for reminders.

## API for bots and AI

Create a key in Admin → API keys, then:

```bash
curl -H "Authorization: Bearer <key>" https://your-domain/api/v1/reminders?days=7
curl -H "Authorization: Bearer <key>" "https://your-domain/api/v1/overview?from=2026-08-03&to=2026-08-09"
```

See [docs/API.md](docs/API.md) for the response format.

## Test the Docker image locally

Before deploying, check the production image on your own computer:

1. Install **Docker Desktop** from <https://www.docker.com/products/docker-desktop/> (on a Mac, pick Apple Silicon or Intel), open it and wait until it says "running".
2. Run the automatic check. It builds the image, starts it on port 3001, tests login, security headers, non-root user, read-only files and data surviving a restart, then removes everything:

   ```bash
   npm run docker:test
   ```

3. To click around in the Docker version yourself: `npm run docker:local`, then `docker compose -f docker-compose.local.yml exec app node src/cli.js create-admin "YourNick"` in another terminal, and open the printed link (http://localhost:3001). Stop with `Ctrl+C`.

The same check also runs on GitHub Actions on every push.

## Deploy

See [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md) (Docker, with automatic HTTPS from the shared [server-caddy](https://github.com/iinurmi/server-caddy), which several apps on one server can share). The same steps work on any Linux server. The app can live on its own subdomain (`https://cal.example.fi`) or under a path (`https://example.fi/cs-kalenteri`). Set this with `BASE_URL`.

## Roadmap ideas

- Public read-only share link for opponents (only shows slots with enough players)
- Book a match slot and show it in the calendar
- Discord reminder bot using `/api/v1/reminders`
- Discord bot to schedule matches

## Project history

- [CHANGELOG.md](CHANGELOG.md): what changed in each version
- [docs/decisions/](docs/decisions/): why key things are built the way they are

## Security

See [SECURITY.md](SECURITY.md).
