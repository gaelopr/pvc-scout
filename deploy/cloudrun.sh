#!/usr/bin/env bash
# Build and deploy PVC Scout to Cloud Run.
#
#   PROJECT_ID=my-project ./deploy/cloudrun.sh
#   PROJECT_ID=my-project REGION=europe-west1 SERVICE=pvc-scout ./deploy/cloudrun.sh
#
# Requires: gcloud authenticated (gcloud auth login), billing enabled, and Git
# LFS objects materialised (git lfs pull).
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID to your Google Cloud project id}"
REGION="${REGION:-europe-west1}"
SERVICE="${SERVICE:-pvc-scout}"
REPO="${REPO:-pvc-scout}"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/app:latest"

cd "$(dirname "$0")/.."

if [ ! -s artifacts/model.joblib ] || [ "$(wc -c < artifacts/model.joblib)" -lt 10000 ]; then
  echo "artifacts/model.joblib looks like a Git LFS pointer; run: git lfs install && git lfs pull" >&2
  exit 1
fi

gcloud config set project "$PROJECT_ID" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com >/dev/null

if ! gcloud artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$REPO" \
    --repository-format=docker --location="$REGION"
fi

gcloud builds submit --tag "$IMAGE" --file deploy/Dockerfile .

gcloud run deploy "$SERVICE" \
  --image "$IMAGE" \
  --region "$REGION" \
  --allow-unauthenticated \
  --port 8080 \
  --memory 1Gi --cpu 1 \
  --concurrency 8 \
  --timeout 300 \
  --min-instances 0 --max-instances 2 \
  --set-env-vars "PVC_LOG_LEVEL=INFO,PVC_RATE_LIMIT=60"

echo
echo "Service URL:"
gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)'
