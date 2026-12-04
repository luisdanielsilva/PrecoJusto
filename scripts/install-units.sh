#!/usr/bin/env bash
# Installs the repo's systemd user units and (re)starts them. No sudo needed,
# except once: `sudo loginctl enable-linger deploy` so they run at boot.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
dest="$HOME/.config/systemd/user"
mkdir -p "$dest"
for unit in "$here"/deploy/systemd/*.service "$here"/deploy/systemd/*.timer; do
  # template units (name@.service) are installed but not enabled
  [ -e "$unit" ] || continue
  install -m 644 "$unit" "$dest/"
done
systemctl --user daemon-reload
systemctl --user enable --now precojusto.service
for timer in "$here"/deploy/systemd/*.timer; do
  [ -e "$timer" ] && systemctl --user enable --now "$(basename "$timer")"
done
loginctl show-user "$USER" -p Linger | grep -q 'Linger=yes' \
  || echo "WARNING: linger is off, so the service will not start at boot. Run once: sudo loginctl enable-linger $USER"
