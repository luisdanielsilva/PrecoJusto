#!/usr/bin/env bash
# Weekly: an ENCRYPTED copy of the database, by email, off this machine (same approach as the portfolio tracker).
# The nightly backup (scripts/backup.js) stays on this disk; this survives a dead disk.
#   scripts/backup-offsite.sh            snapshot, encrypt (gpg AES256 with BACKUP_PASSPHRASE), verify, email
#   scripts/backup-offsite.sh --dry-run  everything except the email
# Restore: gpg -d precos-<day>.db.gz.gpg | gunzip > precos.db
# Label photos are NOT included: they are temporary and personal (deleted after reading/verification).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; set +a
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups/precojusto}"
say() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { say "ERROR: $*" >&2; exit 1; }

[ -n "${BACKUP_PASSPHRASE:-}" ] || fail "BACKUP_PASSPHRASE is not set in .env: the copy would be unreadable on restore"
[ -n "${BACKUP_EMAIL_TO:-}" ] || fail "BACKUP_EMAIL_TO is not set in .env"

node scripts/backup.js >/dev/null || fail "the snapshot failed: not sending anything"
SNAP="$(ls -1t "$BACKUP_DIR"/precos-*.db.gz 2>/dev/null | head -1)"
[ -n "$SNAP" ] || fail "no snapshot in $BACKUP_DIR"
ENC="$BACKUP_DIR/$(basename "$SNAP").gpg"
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --quiet --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-count 65011712 \
  --passphrase-fd 0 --output "$ENC" "$SNAP"
chmod 600 "$ENC"
trap 'rm -f "$ENC"' EXIT

# Prove it decrypts back to a valid gzip of a SQLite database before trusting it anywhere.
( set +o pipefail; gunzip -c "$SNAP" 2>/dev/null | head -c 15 ) | grep -q "SQLite format 3" || fail "the snapshot is not a SQLite database"
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --quiet --decrypt --passphrase-fd 0 "$ENC" | cmp -s - "$SNAP" \
  || fail "the encrypted copy does not decrypt back to the snapshot"
say "encrypted and verified: $(basename "$ENC") ($(du -h "$ENC" | cut -f1))"

if [ "${1:-}" = "--dry-run" ]; then say "dry run: not sending"; exit 0; fi
node --env-file-if-exists=.env scripts/send-backup.js "$ENC" || fail "the email failed"
say "done"
