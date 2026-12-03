#!/usr/bin/env bash
# Deploys origin/main (or DEPLOY_REF) into the running copy. Stops at the first
# failure and puts the previous version back, so a bad deploy never stays live.
set -euo pipefail
APP="${APP_DIR:-$HOME/apps/precojusto}"
REF="${DEPLOY_REF:-origin/main}"
SERVICE="${SERVICE:-precojusto.service}"
REPO="https://github.com/luisdanielsilva/PrecoJusto.git"

[ -d "$APP/.git" ] || git clone -q "$REPO" "$APP"
cd "$APP"
port="$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2 || true)"; port="${port:-3210}"
prev="$(git rev-parse HEAD)"

healthy() {
  for _ in $(seq 1 20); do
    curl -fs "http://127.0.0.1:$port/health" >/dev/null && return 0
    sleep 0.5
  done
  return 1
}

rollback() {
  echo "DEPLOY FAILED ($1): going back to ${prev:0:7}" >&2
  git reset -q --hard "$prev"
  npm ci -q --omit=dev
  systemctl --user restart "$SERVICE" || true
  healthy && echo "previous version is running again" >&2
  exit 1
}

git fetch -q origin
git reset -q --hard "$REF"            # the running copy is never edited by hand
new="$(git rev-parse HEAD)"
echo "deploying ${new:0:7} (was ${prev:0:7})"

npm ci -q --omit=dev || rollback "npm ci"
npm test >/tmp/precojusto-deploy-test.log 2>&1 || { tail -20 /tmp/precojusto-deploy-test.log >&2; rollback "tests"; }
if [ -f scripts/backup.js ]; then node --env-file-if-exists=.env scripts/backup.js || rollback "backup"; fi
scripts/install-units.sh >/dev/null 2>&1 || rollback "install units"
systemctl --user restart "$SERVICE" || rollback "restart"
healthy || rollback "health check"
echo "deployed ${new:0:7}: $(curl -s "http://127.0.0.1:$port/health")"
