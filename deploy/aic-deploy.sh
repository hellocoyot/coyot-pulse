#!/usr/bin/env bash
# Coyot Pulse · deploy to the AIC VPS from a clean checkout of main.
# Needs an SSH master connection the operator opened (password typed by them in their own terminal):
#   ssh -o ControlMaster=yes -o ControlPath=/tmp/coyot-pulse-ssh -o ControlPersist=2h -p 20184 root@148.113.6.25 'echo ready'
# Then:  bash deploy/aic-deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -z "$(git status --porcelain)" ]] || { echo 'Commit changes before deploying.' >&2; exit 1; }
REV=$(git rev-parse HEAD)
SERVER=${PULSE_SSH_TARGET:-root@148.113.6.25}
PORT=${PULSE_SSH_PORT:-20184}
SSH=(ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o "ControlPath=${PULSE_SSH_SOCKET:-/tmp/coyot-pulse-ssh}" -p "$PORT")
[[ -n "${PULSE_KNOWN_HOSTS:-}" ]] && SSH+=(-o "UserKnownHostsFile=$PULSE_KNOWN_HOSTS")
SSH+=("$SERVER")

TMP=$(mktemp -d "${TMPDIR:-/tmp}/coyot-pulse.XXXXXXXX"); trap 'rm -rf "$TMP"' EXIT
echo "→ building release $REV"
mkdir -p "$TMP/app"
git archive HEAD | tar -x -C "$TMP/app" -f -
( cd "$TMP/app" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --silent )
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$TMP/release.tgz" -C "$TMP/app" .
LOCAL_SUM=$(shasum -a 256 "$TMP/release.tgz" | cut -d' ' -f1)

echo "→ uploading"
"${SSH[@]}" "cat > /tmp/coyot-pulse-$REV.tgz" < "$TMP/release.tgz"
"${SSH[@]}" "cat > /tmp/coyot-pulse-$REV.nginx.conf" < deploy/pulse.aic.nginx.conf
"${SSH[@]}" "cat > /tmp/coyot-pulse-$REV.install.sh" < deploy/remote-install.sh
REMOTE_SUM=$("${SSH[@]}" "sha256sum /tmp/coyot-pulse-$REV.tgz" | cut -d' ' -f1)
[[ "$LOCAL_SUM" == "$REMOTE_SUM" ]] || { echo "✖ upload checksum mismatch" >&2; exit 1; }

echo "→ installing on the server"
"${SSH[@]}" "bash /tmp/coyot-pulse-$REV.install.sh $REV"
