# PVC Scout — one image, one public port.
#
# The Next.js server is the only public surface: its route handlers proxy to
# FastAPI on loopback inside the same container, so there is no cross-origin
# configuration and only one URL to publish.
#
#   docker build -f deploy/Dockerfile -t pvc-scout .
#   docker run --rm -p 8080:8080 -e PORT=8080 pvc-scout

# ---------------------------------------------------------------- front build
FROM node:22-bookworm-slim AS web-deps
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1
COPY web/package.json web/package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS web-build
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=web-deps /web/node_modules ./node_modules
COPY web/ ./
RUN npm run build

# -------------------------------------------------------------------- runtime
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production

WORKDIR /app

# Only the inference dependencies: no streamlit, no matplotlib.
COPY deploy/requirements-runtime.txt ./
RUN pip install --no-cache-dir -r requirements-runtime.txt

# Pipeline code, evaluated artefacts and the MIT-BIH records the app replays.
COPY src/ src/
COPY api/ api/
COPY reports/ reports/
COPY data/ data/
COPY artifacts/ artifacts/

# Node runtime for the already-built Next server.
COPY --from=node:22-bookworm-slim /usr/local/bin/node /usr/local/bin/node

# Standalone output: server.js + traced node_modules, plus the static assets
# and public files that Next does not copy into it.
COPY --from=web-build /web/.next/standalone ./web
COPY --from=web-build /web/.next/static ./web/.next/static
COPY --from=web-build /web/public ./web/public

COPY deploy/start.sh /app/start.sh
RUN chmod +x /app/start.sh

ENV PORT=8080 \
    PY_API_URL=http://127.0.0.1:8000 \
    PVC_LOG_LEVEL=INFO \
    PVC_TRUST_PROXY=1

EXPOSE 8080
CMD ["/app/start.sh"]
