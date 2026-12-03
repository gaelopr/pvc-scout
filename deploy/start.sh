#!/bin/sh
# Container entrypoint: FastAPI on loopback, Next.js on $PORT.
set -eu

export PY_API_URL="${PY_API_URL:-http://127.0.0.1:8000}"
export HOSTNAME="0.0.0.0"
export PORT="${PORT:-8080}"

cd /app
python -m uvicorn api.main:app --host 127.0.0.1 --port 8000 --workers 1 &

# Wait for the model to load before taking traffic, so the first request is not
# a 503 from the proxy.
ready=""
attempt=0
while [ "$attempt" -lt 90 ]; do
  if python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)" 2>/dev/null; then
    ready="yes"
    break
  fi
  attempt=$((attempt + 1))
  sleep 1
done

if [ -z "$ready" ]; then
  echo "pvc-scout: inference service did not become ready in 90s" >&2
  exit 1
fi

cd /app/web
exec node server.js
