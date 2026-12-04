#!/usr/bin/env bash
# usage: devserver.sh start|stop   — test server on 3299 with a scratch DB (/tmp/pj-ui.db), two users Ana (ana@x) and Rui.
PORT=3299
stop() { local pid; pid=$(ss -ltnp 2>/dev/null | grep ":$PORT " | grep -o 'pid=[0-9]*' | cut -d= -f2); [ -n "$pid" ] && kill "$pid" && sleep 0.5; return 0; }
case "$1" in
  stop) stop ;;
  start)
    stop
    cd "$(dirname "$0")/.." || exit 1
    rm -f /tmp/pj-ui.db*
    DB_PATH=/tmp/pj-ui.db node scripts/add-user.js --name Ana --tailscale-login ana@x >/dev/null
    DB_PATH=/tmp/pj-ui.db node scripts/add-user.js --name Rui >/dev/null
    [ -n "${SEED:-}" ] && DB_PATH=/tmp/pj-ui.db node -e "$SEED"
    PORT=$PORT DB_PATH=/tmp/pj-ui.db COOKIE_SECRET=x INTERNAL_TOKEN=dev-internal setsid nohup node src/server.js >/tmp/pj-ui.log 2>&1 < /dev/null &
    for _ in $(seq 1 20); do curl -fs 127.0.0.1:$PORT/health >/dev/null && { echo "dev server up on $PORT"; exit 0; }; sleep 0.25; done
    echo "dev server FAILED:"; tail -5 /tmp/pj-ui.log; exit 1 ;;
esac
