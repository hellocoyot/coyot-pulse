#!/usr/bin/env bash
# Coyot Pulse · installer that runs ON the AIC VPS (as root). Called by deploy/aic-deploy.sh.
# Isolated like Coyot Leads: own user, runtime, service, data dir, env file and nginx site.
# Never touches Wabi, Leads, eduapp or smartbill.
set -euo pipefail
REV="$1"
ARCHIVE="/tmp/coyot-pulse-$REV.tgz"
NGINX_SRC="/tmp/coyot-pulse-$REV.nginx.conf"
APP=/opt/coyot-pulse
RT=/opt/coyot-pulse-runtime
DATA=/var/lib/coyot-pulse
ENVF=/etc/coyot-pulse.env
SITE=/etc/nginx/sites-available/coyot-pulse
PORT=23130

echo "→ user, data dir, runtime"
id coyotpulse >/dev/null 2>&1 || useradd --system --no-create-home --home-dir "$DATA" --shell /usr/sbin/nologin coyotpulse
install -d -o coyotpulse -g coyotpulse -m 0700 "$DATA"
if [ ! -x "$RT/bin/node" ]; then
  install -d -m 0755 "$RT/bin"
  install -m 0755 /opt/coyot-leads-runtime/bin/node "$RT/bin/node"
fi
"$RT/bin/node" -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<13)) process.exit(1); require('node:sqlite')" \
  || { echo "Node runtime too old for Pulse (needs 22.13+)"; exit 1; }

echo "→ secrets (generated on the server, only once)"
if [ ! -f "$ENVF" ]; then
  ( umask 077
    PW=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-20)
    SEC=$(openssl rand -hex 32)
    printf 'ADMIN_PASSWORD=%s\nSECRET=%s\nPORT=%s\nDATA_DIR=%s\nNODE_ENV=production\n' "$PW" "$SEC" "$PORT" "$DATA" > "$ENVF" )
  chown root:root "$ENVF"; chmod 0600 "$ENVF"
  echo "  created $ENVF (view the admin password with: sudo grep ADMIN_PASSWORD $ENVF)"
fi

echo "→ release $REV"
REL="$APP/releases/$REV"
install -d -m 0755 "$APP/releases"
rm -rf "$REL"; install -d -m 0755 "$REL"
tar -xzf "$ARCHIVE" -C "$REL" --no-same-owner
chown -R root:root "$REL"; chmod -R a+rX,go-w "$REL"
PREV=$(readlink -f "$APP/current" 2>/dev/null || true)
ln -sfn "$REL" "$APP/current.new" && mv -Tf "$APP/current.new" "$APP/current"

echo "→ systemd units"
cat > /etc/systemd/system/coyot-pulse.service <<UNIT
[Unit]
Description=Coyot Pulse live quizzes and session feedback
After=network.target

[Service]
User=coyotpulse
Group=coyotpulse
EnvironmentFile=$ENVF
WorkingDirectory=$APP/current
ExecStart=$RT/bin/node --disable-warning=ExperimentalWarning --max-old-space-size=256 $APP/current/server/server.mjs
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA
MemoryMax=384M
TasksMax=64
LimitNOFILE=16384
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/coyot-pulse-backup.service <<UNIT
[Unit]
Description=Coyot Pulse daily database backup

[Service]
Type=oneshot
User=coyotpulse
Group=coyotpulse
EnvironmentFile=$ENVF
WorkingDirectory=$APP/current
ExecStart=$RT/bin/node --disable-warning=ExperimentalWarning $APP/current/server/backup.mjs
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA
UMask=0077
UNIT
cat > /etc/systemd/system/coyot-pulse-backup.timer <<UNIT
[Unit]
Description=Daily Coyot Pulse backup

[Timer]
OnCalendar=*-*-* 02:30:00 UTC
RandomizedDelaySec=600
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --quiet coyot-pulse coyot-pulse-backup.timer
systemctl restart coyot-pulse
systemctl start coyot-pulse-backup.timer

echo "→ health check"
ok=0
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
if [ "$ok" != 1 ]; then
  echo "✖ Pulse did not become healthy"; journalctl -u coyot-pulse -n 30 --no-pager
  if [ -n "$PREV" ] && [ "$PREV" != "$REL" ]; then ln -sfn "$PREV" "$APP/current"; systemctl restart coyot-pulse; echo "  rolled back to $PREV"; fi
  exit 1
fi

echo "→ nginx site (pulse.coyot.ai only)"
BACKUP=""
if [ -f "$SITE" ]; then BACKUP="$SITE.bak.$(date +%s)"; cp -p "$SITE" "$BACKUP"; fi
install -m 0644 "$NGINX_SRC" "$SITE"
ln -sfn "$SITE" /etc/nginx/sites-enabled/coyot-pulse
if ! nginx -t 2>/tmp/coyot-pulse-nginx-test.log; then
  cat /tmp/coyot-pulse-nginx-test.log
  if [ -n "$BACKUP" ]; then mv -f "$BACKUP" "$SITE"; else rm -f /etc/nginx/sites-enabled/coyot-pulse "$SITE"; fi
  echo "✖ nginx config test failed — Pulse site removed/restored, nginx NOT reloaded"; exit 1
fi
systemctl reload nginx
[ -n "$BACKUP" ] && rm -f "$BACKUP"

curl -fsS -H 'Host: pulse.coyot.ai' http://127.0.0.1/healthz >/dev/null && echo "✓ nginx → Pulse OK"
rm -f "$ARCHIVE" "$NGINX_SRC" "/tmp/coyot-pulse-$REV.install.sh"
# keep the 5 newest releases for rollback
ls -1dt "$APP"/releases/* | tail -n +6 | xargs -r rm -rf
echo "✓ Coyot Pulse $REV is live on 127.0.0.1:$PORT"
