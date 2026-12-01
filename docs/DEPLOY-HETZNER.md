# Deploy to Hetzner (or any Linux server)

Total cost is roughly €4–5/month for the smallest Hetzner Cloud server. These steps work on any Ubuntu/Debian server.

## 0. Test locally first

Run `npm run docker:test` on your laptop with Docker Desktop (see the README), or check that the **docker** job is green on GitHub Actions. If it passes, the server will run the same image.

## 1. Create the server

1. In the Hetzner Cloud Console, create a server: **Ubuntu 24.04**, the smallest type (e.g. CX22), location Helsinki.
2. Add your **SSH key** (not a password).
3. Under Firewalls, create one that allows inbound **22, 80, 443** only, and attach it.
4. At your domain registrar, add a DNS `A` record, e.g. `cal.yourdomain.fi` → the server's IPv4.

## 2. Install Docker

```bash
ssh root@<server-ip>
apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh
apt install -y unattended-upgrades git
```

## 3. Get the app and configure it

```bash
git clone https://github.com/<you>/cs-team-calendar.git /opt/calendar
cd /opt/calendar
cp .env.example .env
nano .env        # set BASE_URL=https://cal.yourdomain.fi and DOMAIN=cal.yourdomain.fi
mkdir -p data && chown 1000:1000 data
docker compose up -d --build
docker compose exec app node --disable-warning=ExperimentalWarning src/cli.js create-admin "YourNick"
```

Open the printed link on your phone. Caddy gets the HTTPS certificate automatically on the first request.

## 4. Update to a new version

```bash
cd /opt/calendar && git pull && docker compose up -d --build
```

## 5. Backups

```bash
# daily at 04:00, keep 30 days
cat > /etc/cron.d/calendar-backup <<'EOF'
0 4 * * * root cd /opt/calendar && docker compose exec -T app node --disable-warning=ExperimentalWarning src/cli.js backup && find data/backups -name '*.db' -mtime +30 -delete
EOF
```

Copy `data/backups/` off the server now and then (e.g. `scp`), or enable Hetzner's server backups (+20%).

## 6. Move to another server

1. On the old server: `docker compose down`, then copy the `/opt/calendar/data` folder.
2. On the new server: do steps 2–3, put the `data` folder in place before `docker compose up -d`.
3. Point DNS at the new IP. Login links keep working as long as `BASE_URL` stays the same.
