# Self-hosting guide

Run your own copy of the team calendar on a small Linux server with HTTPS. This guide uses **Hetzner Cloud**, but any Ubuntu/Debian server works the same way.

- **Time:** about 45 minutes, plus waiting for a new domain to activate (anything from minutes to a few days).
- **Cost (2026):** about €6/month plus VAT for the smallest Hetzner server with IPv4, plus €10–20/year for a domain.
- **Skills:** copy-pasting commands into a terminal. No programming needed.

## Overview

| # | Step | Where | Needs the domain? |
|---|---|---|---|
| 1 | [Get a domain](#1-get-a-domain) | Domain registrar | – |
| 2 | [Create an SSH key](#2-create-an-ssh-key) | Your computer | No |
| 3 | [Create the server](#3-create-the-server) | Hetzner Console | No |
| 4 | [Install Docker](#4-log-in-and-install-docker) | Server | No |
| 5 | [Download and configure the app](#5-download-and-configure-the-app) | Server | No |
| 6 | [Test the server (optional)](#6-test-the-server-optional) | Server | No |
| 7 | [Point the domain to the server](#7-point-the-domain-to-the-server) | Domain registrar | Yes |
| 8 | [Start the app](#8-start-the-app) (and the shared Caddy for HTTPS) | Server | Yes |
| 9 | [Create your admin account](#9-create-your-admin-account) | Server | Yes |
| 10 | [Set up the team in the app](#10-set-up-the-team-in-the-app) | Browser / phone | Yes |
| 11 | [Turn on backups](#11-turn-on-backups) | Server | – |

After that: [updating](#updating-to-a-new-version), [restoring a backup](#restoring-a-backup), [moving servers](#moving-to-another-server) and [troubleshooting](#troubleshooting).

> **Commands:** lines in grey boxes are typed or pasted into a terminal. *Your computer* means the Terminal app on your Mac/PC. *Server* means after you've logged in with `ssh` (the prompt then starts with `root@…`).

---

## 1. Get a domain

You need a domain name for HTTPS, e.g. `yourteam.fi`. Buy one from any registrar, e.g. Zoner, Louhi or Domainkeskus for `.fi` (anyone can buy one), or Cloudflare, Porkbun or Namecheap for `.com`.

- Compare the **renewal** price, not only the first year.
- Make sure you can edit **DNS records** yourself. All the ones above allow it.
- Protect the registrar account with a strong password and **two-factor login**. Whoever controls your DNS can redirect your site.

A new `.fi` domain can take 1–3 days to activate. You can do steps 2–6 in the meantime.

Then decide **where** the calendar lives. You'll need this in step 5:

| Style | Address example | Good for |
|---|---|---|
| Under a path | `https://yourteam.fi/cs-kalenteri` | The domain is only for the calendar, or for your own trusted pages |
| Own subdomain | `https://cal.yourteam.fi` | You'll host other things on the main domain too (safer separation) |

## 2. Create an SSH key

An SSH key is how you log in to the server, instead of a password. Do this **once** on your computer.

**With 1Password (recommended):** 1Password → **New Item → SSH Key → Generate** (type Ed25519). Then **Settings → Developer → Use the SSH Agent**. Copy the **public key** from the item.

**Without 1Password:**

```bash
ssh-keygen -t ed25519 -C "calendar-server"
```

Press Enter at the questions; a passphrase is recommended. Then copy the **public** key:

```bash
pbcopy < ~/.ssh/id_ed25519.pub
```

The public key (starts with `ssh-ed25519`) is safe to paste into Hetzner. **Never share the private key** (the file without `.pub`).

## 3. Create the server

In the [Hetzner Cloud Console](https://console.hetzner.cloud) → **Add Server**:

| Setting | Choose |
|---|---|
| Location | Helsinki (or closest to your team) |
| Image | Ubuntu 24.04 |
| Type | The cheapest available. Any 1 GB+ plan works, Intel/AMD or ARM |
| Networking | Public IPv4 ✅ and IPv6 ✅ |
| SSH keys | Paste your public key from step 2 |
| Volumes | None (the database is tiny) |
| Firewalls | Create one allowing inbound **TCP 22, 80, 443** and **ICMP**, then select it |
| Backups | Optional (+20%). Step 11 sets up daily backups anyway |
| Name | e.g. `cs-calendar` |

Click **Create & Buy**, then write down the server's **IPv4 address**.

## 4. Log in and install Docker

On your computer:

```bash
ssh root@YOUR-SERVER-IP
```

The first time, type `yes` to trust the server. With 1Password, approve with Touch ID.

> `Permission denied (publickey)`? Your computer isn't offering the key. See [Troubleshooting](#troubleshooting).

On the server, update it and install Docker. This takes 2–4 minutes; if a blue/purple screen asks a question, press Enter:

```bash
apt update && apt upgrade -y && apt install -y unattended-upgrades git curl && curl -fsSL https://get.docker.com | sh && docker --version && docker compose version
```

It should end with two version lines (`Docker version …` and `Docker Compose version …`). You can ignore the "rootless mode" notes in the output.

## 5. Download and configure the app

On the server. Replace the two addresses with **your** choice from step 1:

```bash
git clone https://github.com/iinurmi/CS-team-availability-calendar.git /opt/calendar
cd /opt/calendar
printf 'BASE_URL=https://yourteam.fi/cs-kalenteri\n' > .env
mkdir -p data && chown 1000:1000 data
cat .env
```

| Style | `BASE_URL` | `DOMAIN` (for Caddy, step 8) |
|---|---|---|
| Under a path | `https://yourteam.fi/cs-kalenteri` | `yourteam.fi` |
| Own subdomain | `https://cal.yourteam.fi` | `cal.yourteam.fi` |

**Choose `BASE_URL` before inviting players.** It's part of every login link.

## 6. Test the server (optional)

This builds the app and runs 12 automatic checks (login, security headers, non-root user, data surviving a restart) in a temporary copy that cleans up after itself. It works before the domain is active:

```bash
cd /opt/calendar && bash scripts/docker-smoke-test.sh
```

It should end with `Result: 12 passed, 0 failed`. **Don't start the real app before step 7 is done.** Without a working domain, the HTTPS setup keeps failing.

## 7. Point the domain to the server

When the domain is active, open your registrar's **DNS settings** and set one **A** record:

| Type | Name | Value |
|---|---|---|
| A | `@` (the domain itself), or `cal` for the subdomain style | your server's IPv4 |

- If an A record for that name already exists (registrars often add a "parking" one), **edit** it. Don't add a second one, or visitors would randomly land on the old address.
- If there's an **AAAA** record for the same name pointing elsewhere, delete it (or set it to the server's IPv6).
- Leave `www`, MX and TXT records alone.

Check it from your computer. It should print your server's IP:

```bash
dig +short yourteam.fi @1.1.1.1
```

## 8. Start the app

HTTPS is handled by a small separate setup, [server-caddy](https://github.com/iinurmi/server-caddy), in `/opt/caddy`. It's shared by every app on the server, so you set it up only once. If the server already has it, skip the first command.

On the server. Replace `yourteam.fi` with your `DOMAIN` from step 5:

```bash
docker network create web; mkdir -p /opt/caddy-apps && git clone https://github.com/iinurmi/server-caddy.git /opt/caddy && printf 'DOMAIN=yourteam.fi\n' > /opt/caddy/.env && cat /opt/caddy/.env
```

Then start the calendar, tell Caddy about it, and start Caddy:

```bash
cd /opt/calendar && docker compose up -d --build && printf 'handle {\n\treverse_proxy calendar:3000\n}\n' > /opt/caddy-apps/calendar.caddy && cd /opt/caddy && docker compose up -d && sleep 20 && docker compose ps && docker compose logs 2>&1 | grep -iE "certificate obtained|error" | tail -5
```

The route file sends every visit that no other app claims to the calendar. If Caddy was **already running** for other apps, also run `cd /opt/caddy && docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` so it reads the new file.

You should see:
- **caddy** running, and `docker compose ps` in `/opt/calendar` showing **app** "healthy" after ~30 s
- `certificate obtained successfully`. A warning about "OCSP stapling" is harmless.

Open your address, e.g. `https://yourteam.fi/cs-kalenteri`. You should see the login screen.

> Your **own** computer may still show a "not secure" warning or a parking page for up to a few hours, because it remembers the old address. Phones on mobile data usually work at once. See [Troubleshooting](#troubleshooting).

## 9. Create your admin account

On the server, use your nickname:

```bash
docker compose exec app node --disable-warning=ExperimentalWarning src/cli.js create-admin "YourNick"
```

It prints your **personal login link**. That link logs you in without a password, so treat it like one:
1. Save it in your password manager.
2. Open it on your phone, then choose **Share → Add to Home Screen**.

**Optional: an admin password as a second way in.** It's handy on a new computer. Running this logs you out everywhere, so do it **before** you open your link:

```bash
docker compose exec app node --disable-warning=ExperimentalWarning src/cli.js set-password "YourNick" --generate
```

**Double-click** the printed password (24 letters and digits) and save it in your password manager. Then open the login page with `?admin` at the end of the address (e.g. `https://yourteam.fi/cs-kalenteri/?admin`) and use **Admin login with password**. The form is hidden from the normal login screen. Type your nickname yourself, and don't let the browser autofill an old password.

## 10. Set up the team in the app

In the **Admin** tab:

1. **Team:** set the team name and how many players are needed (e.g. 5).
2. **Seasons → New season:** start and end date (max ~6 months), game days, and the match start times.
3. **Members:** add each player by nickname. The app shows their **personal link**. Send it to them **privately** (DM, not the team channel).
4. Tell players to open the link on their phone and tap **Add to Home Screen**. They can find their link again anytime via **My link**.

Need a link again later? **Show link** next to the player. Lost phone or leaked link? **New link**: the old link stops working and the player is logged out everywhere.

## 11. Turn on backups

On the server. This makes a daily backup at 04:00 and keeps 30 days:

```bash
printf '0 4 * * * root cd /opt/calendar && docker compose exec -T app node --disable-warning=ExperimentalWarning src/cli.js backup && find data/backups -name "*.db" -mtime +30 -delete\n' > /etc/cron.d/calendar-backup && cat /etc/cron.d/calendar-backup
```

Now and then, copy backups off the server. On your computer:

```bash
scp -r root@YOUR-SERVER-IP:/opt/calendar/data/backups ~/calendar-backups
```

Backups contain only the database. The key that lets the app show links again (`data/link.key`) stays on the server on purpose, so a lost backup doesn't reveal anyone's login.

**Recommended:** a free uptime monitor, e.g. UptimeRobot, checking `https://yourteam.fi/healthz` every 5 minutes. It emails you if the calendar goes down.

---

## Updating to a new version

Always back up first. On the server:

```bash
cd /opt/calendar && docker compose exec -T app node --disable-warning=ExperimentalWarning src/cli.js backup && git pull && docker compose up -d --build
```

Logins and data are kept. Database changes in new versions run automatically. Check [CHANGELOG.md](../CHANGELOG.md) for steps marked **⚠️ Deploy**.

> **Updating from v0.12 or older?** Don't use the command above for that update. Up to v0.12 the calendar had its own Caddy; from v0.13 it uses the shared [server-caddy](https://github.com/iinurmi/server-caddy). Follow [Moving from the built-in Caddy](#moving-from-the-built-in-caddy-v012-or-older) below instead. It takes about 30 seconds of downtime and keeps your HTTPS certificates.

## Moving from the built-in Caddy (v0.12 or older)

Up to v0.12, the calendar had Caddy inside it (`/opt/calendar`). From v0.13 it uses the shared [server-caddy](https://github.com/iinurmi/server-caddy) in `/opt/caddy`. Do this move once, instead of the normal update. It takes about 20–30 seconds of downtime, keeps the HTTPS certificates, and can be undone.

**1. Preparation** (no downtime, any time before step 2):

```bash
docker volume ls | grep caddy
```

You should see `calendar_caddy_data`. If the name is different, use your name in the commands below.

```bash
git clone https://github.com/iinurmi/server-caddy.git /opt/caddy && cd /opt/caddy && grep '^DOMAIN=' /opt/calendar/.env > .env && cat .env && docker compose pull && docker compose create
```

It should print your domain, e.g. `DOMAIN=example.fi`. Now copy the certificates (the old copy stays, for undoing):

```bash
docker run --rm -v calendar_caddy_data:/from:ro -v shared_caddy_data:/to alpine cp -a /from/. /to/ && docker run --rm -v shared_caddy_data:/d alpine find /d -name "*.crt"
```

You should see a `.crt` file with your domain in its path.

**2. The switch.** This backs up the calendar and updates it. It builds the new version while the old one still runs, adds the calendar's route file, and then swaps the old Caddy for this one:

```bash
cd /opt/calendar && docker compose exec -T app node --disable-warning=ExperimentalWarning src/cli.js backup && git pull && docker compose build && printf 'handle {\n\treverse_proxy calendar:3000\n}\n' > /opt/caddy-apps/calendar.caddy && docker compose up -d --remove-orphans && cd /opt/caddy && docker compose up -d && sleep 10 && docker compose ps && docker compose logs --tail 20
```

If a part fails, the rest doesn't run. If it stopped **before** `docker compose up`, the old setup is still running: run `rm /opt/caddy-apps/calendar.caddy` and look at the error.

**3. Check** on your phone: the calendar and any other apps on the server open normally, with the padlock.

**Undo** (puts back calendar v0.12.0 with its own Caddy and the old certificates, about 1 minute):

```bash
cd /opt/caddy && docker compose down && rm -f /opt/caddy-apps/calendar.caddy && cd /opt/calendar && git checkout v0.12.0 && docker compose up -d --build --remove-orphans
```

The calendar folder then stays on v0.12.0. Before the next normal update, run `cd /opt/calendar && git checkout main`.

**4. Clean up** a week later, when all is well:

```bash
docker volume rm calendar_caddy_data calendar_caddy_config
```

## Other apps on the same domain (optional)

The shared Caddy can serve other apps on this server too, each under its own path, e.g. `https://yourteam.fi/ostoslista`. Each app gets one route file in `/opt/caddy-apps`. See "Add an app" in the [server-caddy README](https://github.com/iinurmi/server-caddy#add-an-app) and [decision 0015](decisions/0015-caddy-in-its-own-repo.md).

Only host apps you trust here: they share the browser origin with the calendar.

## Log in with Discord (optional)

Lets members log in with their Discord account instead of finding their link. It's off until you add two settings. Personal links keep working either way.

**1. Create a Discord application** (free, about 10 minutes):
1. Go to <https://discord.com/developers/applications> and log in with your Discord account.
2. **New Application**, name it e.g. "CS Kalenteri", accept the terms, **Create**.
3. In the left menu, open **OAuth2**.
4. Under **Redirects**, click **Add Redirect** and enter your `BASE_URL` followed by `/auth/discord/callback`, e.g. `https://yourteam.fi/cs-kalenteri/auth/discord/callback`. It must match exactly. **Save Changes**.
5. Copy the **Client ID**.
6. Click **Reset Secret**, confirm, and copy the **Client Secret**. Keep it secret: don't paste it into chats, issues or GitHub. If it ever leaks, reset it here and update `.env`.

**2. Add them to the server**, then restart the app:

```bash
cd /opt/calendar && nano .env
```

Add two lines at the end (no quotes, no spaces around `=`), then save with **Ctrl+O**, **Enter**, and exit with **Ctrl+X**:

```
DISCORD_CLIENT_ID=paste-the-client-id-here
DISCORD_CLIENT_SECRET=paste-the-client-secret-here
```

```bash
docker compose up -d && docker compose logs app --tail 5
```

The log should say `Log in with Discord: on`.

**3. Invite players:** in **Admin → Members**, tap **Discord invite** next to a player (new members get one automatically) and send it privately. They open it, approve on Discord, and are logged in. From then on, **Log in with Discord** on the login screen works on any device. An invite works once and expires after 7 days. Make a new one if needed.

Members who are already logged in can also connect from **Profile → Connect Discord**. Personal links (**Show link**) keep working as a backup for anyone who can't use Discord.

**To turn it off:** remove the two lines from `.env` and run `docker compose up -d`. Connected accounts are remembered, in case you turn it on again.

## Restoring a backup

On the server, using the newest file in `data/backups/`:

```bash
cd /opt/calendar && ls -t data/backups | head -3
docker compose stop app
rm -f data/calendar.db-wal data/calendar.db-shm
cp data/backups/BACKUP-FILE-NAME.db data/calendar.db
docker compose start app
```

## Moving to another server

1. Old server: `cd /opt/calendar && docker compose down`, then copy the whole `/opt/calendar/data` folder to your computer (`scp -r root@OLD-IP:/opt/calendar/data ./calendar-data`).
2. New server: do steps 3–5, put the `data` folder in `/opt/calendar/data` (then `chown -R 1000:1000 /opt/calendar/data`), and keep the same `.env`.
3. Change the DNS A record to the new IP (step 7), then step 8 (including setting up the shared Caddy). Other apps on the old server move the same way, each with its own guide.

Login links keep working as long as `BASE_URL` stays the same.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Permission denied (publickey)` when logging in with ssh | Your computer isn't offering the SSH key | With 1Password: turn on **Settings → Developer → Use the SSH Agent**. Without: check `ls ~/.ssh/*.pub` exists and its contents are in Hetzner's SSH keys |
| Browser says **"not secure"**, or shows the registrar's parking/404 page | Your computer still remembers the old DNS address | Wait up to a few hours, or: quit the browser fully (Cmd+Q); in Chrome also clear `chrome://net-internals/#dns`. On a Mac run `sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder`. Test on a phone with Wi-Fi off |
| `dig` shows a different IP than your server | DNS record not changed yet, or two A records | Fix the A record (step 7) and wait; changes usually show within an hour |
| No `certificate obtained` in the Caddy log | Domain doesn't point to the server yet, or ports 80/443 blocked | Check step 7 with `dig`, check the Hetzner firewall allows TCP 80 and 443, then `cd /opt/caddy && docker compose restart caddy` |
| `502 Bad Gateway`, or another app's page instead of the calendar | Caddy can't find the calendar | Is `/opt/caddy-apps/calendar.caddy` there (step 8)? Is the app running (`cd /opt/calendar && docker compose ps`)? Then reload Caddy |
| Login form says **"too many login attempts"** | Anti-guessing limit after several failed tries | Wait 15 minutes, or on the server: `docker compose restart app` |
| Admin password **"wrong name or password"** although you're sure | The browser or password manager filled in an **old** password, or only part of it was copied | Try in a **private window**, type the nickname yourself and paste the password fresh. Still failing? Run `set-password … --generate` again and double-click to copy |
| Old login link doesn't work | A **New link** was made or `create-admin` was run again (both replace the link) | Admin → **Show link**, or on the server run `create-admin "YourNick"` again for a fresh admin link |
| **Log in with Discord** says "didn't work", or Discord shows "Invalid OAuth2 redirect_uri" | The redirect in the Discord portal doesn't exactly match `BASE_URL` + `/auth/discord/callback`, or the secret in `.env` is wrong or was reset | Fix the redirect (OAuth2 → Redirects) or copy a fresh secret into `.env`, then `docker compose up -d`. `docker compose logs app --tail 20` shows the reason |
| "That Discord account isn't connected yet" | The member hasn't connected Discord, or it was disconnected | Send them a new **Discord invite**, or they log in with the personal link and use **Profile → Connect Discord** |
| "This invite has expired or was already used" | Invites work once, for 7 days, and a new invite replaces the old one | Admin → Members → **Discord invite** again. If they already connected, they just use **Log in with Discord** |
| `-bash: !…: event not found` | A command with `!` was pasted into bash | Use the commands from this guide as written. They avoid `!` |
| Something else | | `docker compose ps` and `docker compose logs app --tail 50` show what the app is doing. Open an issue on GitHub with the output, minus links and passwords |
