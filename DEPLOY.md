# Deploying Coyot Pulse on the AIC server

> **Current production setup (Dec 2026):** Pulse runs on the AIC VPS (`148.113.6.25`) as the
> isolated `coyot-pulse` systemd service on `127.0.0.1:23130`, installed by `deploy/aic-deploy.sh`
> (the server downloads the build from GitHub Releases and checks its SHA-256).
> Public traffic reaches it through a **Cloudflare Tunnel** (`cloudflared` service, tunnel `coyot-pulse`,
> set up by `deploy/tunnel-setup.sh`); `pulse.coyot.ai` is a proxied CNAME to that tunnel.
> The AIC custom domain `pulse.coyot.ai → :80` + nginx site also exist and work (tested 300 held
> connections from one IP), so switching DNS back to an A record `148.113.6.25` (DNS only) is a valid fallback.
> Load tests should run from a stable network (e.g. the VPS itself): a phone hotspot on a mobile network
> corrupted many-parallel TLS connections from one laptop, which looked like a server limit but was not.
> The generic Docker/certbot guide below is kept for other servers.

You'll end up with **https://pulse.coyot.ai** served from your own server:

```
phones / projector ──HTTPS──▶ nginx (pulse.coyot.ai, Let's Encrypt) ──▶ Coyot Pulse (Docker, port 8080) ──▶ data/pulse.db
```

**Server size:** 1–2 vCPU and 1–2 GB RAM is plenty. In load tests, **1,000 simulated players** answered with no errors, and each question reached their phones in under 25 ms.

---

## What you need

- A Linux server (Ubuntu 22.04/24.04 is assumed below) with a **public IP**.
- **Ports 80 and 443** open to the internet. The app's own port (8080) stays private.
- SSH access with `sudo`.

---

## 1. Point the domain at the server

At your DNS provider for **coyot.ai**, add:

| Type | Name | Value |
|---|---|---|
| **A** | `pulse` | your AIC server's public IP |

If a CNAME record for `pulse` pointing to GitHub exists, remove it.

## 2. Install Docker, nginx and certbot (one time)

```bash
curl -fsSL https://get.docker.com | sudo sh
```

```bash
sudo apt-get install -y nginx certbot python3-certbot-nginx git
```

## 3. Get the code and configure it

```bash
sudo git clone https://github.com/hellocoyot/coyot-pulse.git /opt/coyot-pulse
```

```bash
cd /opt/coyot-pulse && sudo cp .env.example .env && sudo nano .env
```

In `.env`, set:

- `ADMIN_PASSWORD`: the password your team will use at `/admin.html`. Use a long one.
- `SECRET`: paste the output of `openssl rand -hex 32`.

## 4. Start the app

```bash
cd /opt/coyot-pulse && sudo docker compose up -d --build
```

Check that it's running. This should print `ok`:

```bash
curl http://127.0.0.1:8080/healthz
```

## 5. nginx + HTTPS

```bash
sudo cp /opt/coyot-pulse/deploy/nginx-pulse.conf /etc/nginx/sites-available/pulse.coyot.ai
```

```bash
sudo ln -s /etc/nginx/sites-available/pulse.coyot.ai /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

```bash
sudo certbot --nginx -d pulse.coyot.ai
```

Open **https://pulse.coyot.ai/admin.html** and sign in with your `ADMIN_PASSWORD`. You're live.

> If the server already uses nginx or Apache for other sites, just add this as another site. The config only answers for `pulse.coyot.ai`. If Apache is in front instead, it needs `mod_proxy_wstunnel` for WebSockets. Ask and we'll provide that config.

---

## Daily backups

The database is a single file at `/opt/coyot-pulse/data/pulse.db`. To keep 14 daily copies in `data/backups/`, run `sudo crontab -e` and add:

```
0 2 * * * cd /opt/coyot-pulse && docker compose exec -T pulse node --disable-warning=ExperimentalWarning server/backup.mjs
```

To also copy them off the server, sync `data/backups/` to Google Drive or another machine using `rclone` or your usual backup tool.

## Updating to a new version

```bash
cd /opt/coyot-pulse && sudo git pull && sudo docker compose up -d --build
```

Players connected during a restart reconnect automatically. Even so, don't update during a live session.

## Before a big session (optional)

Run a rehearsal from any machine with Node 22+. It creates and then deletes a test game:

```bash
URL=https://pulse.coyot.ai ADMIN_PASSWORD=… PLAYERS=300 QUESTIONS=3 npm run loadtest
```

## Useful commands

| What | Command |
|---|---|
| Logs | `sudo docker compose -f /opt/coyot-pulse/docker-compose.yml logs -f --tail 100` |
| Restart | `sudo docker compose -f /opt/coyot-pulse/docker-compose.yml restart` |
| Status | `sudo docker ps` and `curl https://pulse.coyot.ai/healthz` |
| Change the admin password | edit `.env`, then `sudo docker compose up -d` |

## Without Docker (alternative)

1. Install Node.js 22.13+ or 24.
2. Run `npm ci --omit=dev`.
3. Run `npm start` with the same environment variables, under `systemd` or `pm2` so it restarts automatically.
