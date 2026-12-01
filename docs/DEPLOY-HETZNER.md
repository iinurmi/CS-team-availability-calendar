# Deploy to Hetzner (or any Linux server)

Expect roughly €6/month plus VAT for the smallest Hetzner Cloud server with IPv4 (2026 prices; check Hetzner's price page). These steps work on any Ubuntu/Debian server.

## 0. Before you start

- Make sure the **docker** job is green on GitHub Actions (or run `npm run docker:test` locally with Docker Desktop).
- You need an **SSH key** on your computer. Check with `ls ~/.ssh/*.pub`. If there's none, create one:

  ```bash
  ssh-keygen -t ed25519 -C "hetzner"
  ```

  Then copy the public key with `pbcopy < ~/.ssh/id_ed25519.pub`. Never share the file without `.pub`.
- You need a **domain** for HTTPS. If it isn't active yet, you can still do steps 1–3 and 3a, and finish with step 4 later.

## 1. Create the server

1. In the Hetzner Cloud Console, create a server:
   - **Location:** Helsinki
   - **Image:** Ubuntu 24.04
   - **Type:** the cheapest available (any 1 GB+ plan works, Intel/AMD or ARM)
   - **Networking:** keep public IPv4 on
2. Under **SSH keys**, paste your public key. Don't use a root password.
3. Under **Firewalls**, create one that allows inbound **TCP 22, 80, 443** (and ICMP) only, and attach it.
4. Write down the server's **IPv4 address**.

## 2. Log in and install Docker

```bash
ssh root@<server-ip>
```

The first time, type `yes` to trust the server. Then:

```bash
apt update && apt upgrade -y
apt install -y unattended-upgrades git curl
curl -fsSL https://get.docker.com | sh
docker --version && docker compose version
```

## 3. Download the app

```bash
git clone https://github.com/<your-github-user>/<your-repo>.git /opt/calendar
cd /opt/calendar
cp .env.example .env
nano .env        # set BASE_URL and DOMAIN (see below), then Ctrl+O, Enter, Ctrl+X
mkdir -p data && chown 1000:1000 data
```

Pick **one** address style for `.env`:

| Style | `BASE_URL` | `DOMAIN` | DNS record (step 4) |
|---|---|---|---|
| Own subdomain | `https://cal.yourdomain.fi` | `cal.yourdomain.fi` | A, name `cal` |
| Under a path | `https://yourdomain.fi/cs-kalenteri` | `yourdomain.fi` | A, name `@` (the domain itself) |

With the path style, visiting `https://yourdomain.fi` takes people straight to the calendar.

## 3a. Domain not active yet? Test the server anyway

This builds the image and runs the same 12-check Docker test as GitHub Actions, on your server. It uses its own temporary storage and cleans up after itself:

```bash
cd /opt/calendar && bash scripts/docker-smoke-test.sh
```

Every line should show ✅. **Don't run `docker compose up` yet.** Without a working domain, Caddy would keep failing to get a certificate.

## 4. Go live (domain active)

1. At your domain registrar, add a DNS record: type **A**, value **your server's IPv4**. Name it **cal** for the subdomain style, or **@** (the domain itself) for the path style.
2. Check it has spread (this can take from minutes to a few hours). It should print the server IP:

   ```bash
   dig +short cal.yourdomain.fi      # or: dig +short yourdomain.fi
   ```

3. On the server:

   ```bash
   cd /opt/calendar
   docker compose up -d --build
   docker compose logs caddy | tail -20      # look for "certificate obtained successfully"
   docker compose exec app node --disable-warning=ExperimentalWarning src/cli.js create-admin "YourNick"
   ```

4. Open the printed link on your phone, then add your players in the Admin tab.
5. Optional: give yourself an admin password too, as a backup way in. Save the printed password in your password manager:

   ```bash
   docker compose exec app node --disable-warning=ExperimentalWarning src/cli.js set-password "YourNick" --generate
   ```

## 5. Update to a new version

Back up first, then update:

```bash
cd /opt/calendar
docker compose exec -T app node --disable-warning=ExperimentalWarning src/cli.js backup
git pull && docker compose up -d --build
```

## 6. Backups

```bash
# daily at 04:00, keep 30 days
cat > /etc/cron.d/calendar-backup <<'EOF'
0 4 * * * root cd /opt/calendar && docker compose exec -T app node --disable-warning=ExperimentalWarning src/cli.js backup && find data/backups -name '*.db' -mtime +30 -delete
EOF
```

Copy `data/backups/` off the server now and then, e.g. from your Mac: `scp -r root@<server-ip>:/opt/calendar/data/backups ~/calendar-backups`. Or enable Hetzner's server backups (+20%).

Note: `npm run backup` copies only the database. The key for viewable links (`data/link.key`) stays on the server. That's deliberate, so an off-server backup alone doesn't reveal links. If you restore a backup on a new server without that key, everyone can still log in, but "Show link" / "My link" will offer to create new links.

## 7. Move to another server

1. On the old server: `docker compose down`, then copy the `/opt/calendar/data` folder. It includes `link.key`, so links stay viewable.
2. On the new server: do steps 1–3, and put the `data` folder in place before `docker compose up -d`.
3. Point DNS at the new IP. Login links keep working as long as `BASE_URL` stays the same.
