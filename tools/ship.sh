#!/usr/bin/env bash
# usage: ship.sh "<NNN. title>" <body-file> [deploy]
# Commits everything on the current branch, opens a PR, squash-merges it, updates main, optionally deploys.
set -euo pipefail
GH="${GH:-gh}"
cd "$(dirname "$0")/.."
title="$1"; body="$2"
branch="$(git branch --show-current)"
[ "$branch" != main ] || { echo "on main, refusing"; exit 1; }
npm test >/tmp/pj-test.log 2>&1 && ! grep -qE "^# (fail|cancelled) [1-9]" /tmp/pj-test.log || { grep -E "^# (pass|fail|cancelled)|^not ok" /tmp/pj-test.log; echo "TESTS FAIL, not shipping"; exit 1; }
git add -A
git diff --cached --quiet || git commit -q -m "$title" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -q -u origin "$branch" 2>&1 | grep -v '^remote' || true
cp "$body" /tmp/pj-body.md
url="$($GH pr create --title "$title" --body-file /tmp/pj-body.md)"
$GH pr merge "$url" --squash --delete-branch >/dev/null
git checkout -q main && git pull -q
echo "merged $url -> $(git log --oneline -1)"
if [ "${3:-}" = deploy ]; then ./scripts/deploy.sh 2>&1 | grep -E '^deploy|FAILED|previous'; fi
