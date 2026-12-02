#!/usr/bin/env bash
# Codespaces one-click: start the inference API and the web app if they are not
# already answering, so the forwarded port 3000 shows the running app.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 0

if ! curl -sf http://127.0.0.1:8000/health >/dev/null 2>&1; then
  nohup python -m uvicorn api.main:app --host 127.0.0.1 --port 8000 > /tmp/pvc-scout-api.log 2>&1 &
fi

if ! curl -sf http://127.0.0.1:3000 >/dev/null 2>&1; then
  (cd web && nohup npm run dev -- --hostname 127.0.0.1 --port 3000 > /tmp/pvc-scout-web.log 2>&1 &)
fi
