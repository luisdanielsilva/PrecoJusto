#!/usr/bin/env bash
# Matches one product: headless Claude with ONLY the price MCP's tools, JSON out, checked by matcher-write.js.
# usage: scripts/matcher-run.sh <ean>
# Needs in .env: MATCHER_MCP=<name of the MCP server as configured in Claude Code> (see #23).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; set +a
ean="${1:?usage: matcher-run.sh <ean>}"
[[ "$ean" =~ ^[0-9]{8}([0-9]{5})?$ ]] || { echo "bad ean: $ean" >&2; exit 2; }
if [ -z "${MATCHER_MCP:-}" ]; then
  echo "matcher: MATCHER_MCP is not set in .env (the price MCP is not configured yet, see #23); nothing done" >&2
  exit 3
fi
mkdir -p logs
prompt="$(node -e '
  const { openDb } = require("./src/db"); const { buildPrompt } = require("./src/matcher/prompt");
  const db = openDb(); const p = db.prepare("SELECT * FROM products WHERE ean = ?").get(process.argv[1]);
  if (!p) { console.error("unknown product"); process.exit(4); }
  const chains = db.prepare("SELECT chain FROM chain_links WHERE ean = ? AND status = ? ORDER BY chain").pluck().all(p.ean, "pending");
  const failing = db.prepare("SELECT chain FROM chain_links WHERE ean = ? AND status = ? AND fail_count >= 2").pluck().all(p.ean, "matched");
  const all = [...chains, ...failing];
  if (!all.length) { console.error("nothing to match"); process.exit(5); }
  process.stdout.write(buildPrompt(p, all));' "$ean")"
# Only the MCP's tools: no shell, no file access, no web fetch. Turns are capped.
claude -p "$prompt" \
  --allowedTools "mcp__${MATCHER_MCP}" \
  --disallowedTools "Bash,Edit,Write,Read,WebFetch,WebSearch,NotebookEdit" \
  --max-turns "${MATCHER_MAX_TURNS:-12}" \
  --output-format json \
  2>>logs/matcher.err | node scripts/matcher-write.js
