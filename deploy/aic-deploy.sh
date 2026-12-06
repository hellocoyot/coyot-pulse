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
SSH=(ssh -n -o BatchMode=yes -o StrictHostKeyChecking=yes -o "ControlPath=${PULSE_SSH_SOCKET:-/tmp/coyot-pulse-ssh}" -p "$PORT")
[[ -n "${PULSE_KNOWN_HOSTS:-}" ]] && SSH+=(-o "UserKnownHostsFile=$PULSE_KNOWN_HOSTS")
SSH+=("$SERVER")

TMP=$(mktemp -d "${TMPDIR:-/tmp}/coyot-pulse.XXXXXXXX"); trap 'rm -rf "$TMP"' EXIT
echo "→ building release $REV"
mkdir -p "$TMP/app"
git archive HEAD | tar -x -C "$TMP/app" -f -
( cd "$TMP/app" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --silent )
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$TMP/release.tgz" -C "$TMP/app" .
SUM=$(shasum -a 256 "$TMP/release.tgz" | cut -d' ' -f1)
echo "  release size: $(du -h "$TMP/release.tgz" | cut -f1)  sha256: $SUM"

# The AIC network drops SSH connections carrying uploads, so the server downloads the
# release from this (public) repo's GitHub Releases and verifies its SHA-256 instead.
TAG="deploy-${REV:0:12}"
ASSET="coyot-pulse-$REV.tgz"
cp "$TMP/release.tgz" "$TMP/$ASSET"
echo "→ publishing release asset $TAG"
gh release view "$TAG" >/dev/null 2>&1 || gh release create "$TAG" "$TMP/$ASSET" --target "$REV" --prerelease \
  --title "Deploy build ${REV:0:12}" --notes "Built release for the AIC server (code + production node_modules). sha256: $SUM"
URL="https://github.com/hellocoyot/coyot-pulse/releases/download/$TAG/$ASSET"

echo "→ server downloads, verifies and installs"
A="/tmp/coyot-pulse-$REV.tgz"
"${SSH[@]}" "set -e; curl -fsSL --retry 3 -o $A '$URL'; echo '$SUM  $A' | sha256sum -c --quiet; tar -xzf $A -O ./deploy/pulse.aic.nginx.conf > /tmp/coyot-pulse-$REV.nginx.conf; tar -xzf $A -O ./deploy/remote-install.sh > /tmp/coyot-pulse-$REV.install.sh; bash /tmp/coyot-pulse-$REV.install.sh $REV"
echo "✓ deployed $REV"
