#!/usr/bin/env bash
# Coyot Pulse · Cloudflare Tunnel (runs ON the AIC VPS as root, after `cloudflared tunnel login`).
# Why: AIC's HTTPS edge drops long-lived connections once several come from one IP (e.g. a room
# on shared Wi-Fi). The tunnel lets Cloudflare's edge terminate player connections instead and
# reach Pulse over an outbound connection — AIC's edge is bypassed for pulse.coyot.ai only.
set -euo pipefail
NAME=coyot-pulse
HOST=pulse.coyot.ai
ORIGIN=http://127.0.0.1:23130
install -d -m 0700 /etc/cloudflared

if ! cloudflared tunnel list -o json 2>/dev/null | grep -q "\"name\":\"$NAME\""; then
  cloudflared tunnel create "$NAME" >/dev/null
fi
ID=$(cloudflared tunnel list -o json | python3 -c "import json,sys; print([t['id'] for t in json.load(sys.stdin) if t['name']=='$NAME'][0])")
[ -f "/root/.cloudflared/$ID.json" ] && install -m 0600 "/root/.cloudflared/$ID.json" "/etc/cloudflared/$ID.json" && rm -f "/root/.cloudflared/$ID.json"

cat > /etc/cloudflared/config.yml <<CFG
tunnel: $ID
credentials-file: /etc/cloudflared/$ID.json
no-autoupdate: true
ingress:
  - hostname: $HOST
    service: $ORIGIN
    originRequest:
      connectTimeout: 10s
      keepAliveTimeout: 90s
  - service: http_status:404
CFG
chmod 0600 /etc/cloudflared/config.yml
cloudflared --config /etc/cloudflared/config.yml tunnel ingress validate

if ! systemctl list-unit-files cloudflared.service >/dev/null 2>&1 || ! systemctl cat cloudflared >/dev/null 2>&1; then
  cloudflared --config /etc/cloudflared/config.yml service install
fi
systemctl enable --quiet cloudflared
systemctl restart cloudflared
sleep 5
systemctl is-active cloudflared
cloudflared tunnel info "$NAME" | tail -n +1 | head -8
echo "TUNNEL_ID=$ID"
