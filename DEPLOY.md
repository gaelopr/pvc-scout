# Deploy PVC Scout as a public app

Goal: one HTTPS URL where anyone can open the UI, run a held-out record or upload a
single-lead ECG, and get a real result — with no machine of yours running and no
Codespaces session.

## Shape

```
browser ──HTTPS──► Next.js  (public port, $PORT)
                     │  /api/* route handlers
                     ▼
                   FastAPI on 127.0.0.1:8000   (never published)
                     │
                     ▼
                   src/ecgpipe.py + artifacts/model.joblib + data/mitdb
```

One container, one port, same origin. No CORS, no `NEXT_PUBLIC_API_URL`, no second
deployment to keep in sync. `deploy/start.sh` starts uvicorn on loopback, waits for
`/health`, then execs the Next standalone server on `$PORT`.

## Recommended host: Google Cloud Run

Why: it runs the Dockerfile as-is, gives an HTTPS `*.run.app` URL, scales to zero when
nobody is using it, and the free tier covers a demo (2M requests, 360k GiB-seconds,
180k vCPU-seconds per month). Billing must be enabled; a card is required, but this
workload normally stays inside the free tier.

Cold start after a long idle period is roughly 3–8 s (image pull, model load). Set
`--min-instances 1` to remove it, at a small monthly cost.

### What you need

| Item | Why | Where |
|---|---|---|
| Google account + GCP project | Owns the Cloud Run service | console.cloud.google.com |
| Billing account with a card | Cloud Run refuses to deploy without one | Billing → Link a billing account |
| `gcloud` CLI, authenticated | Build and deploy from this machine | `gcloud auth login` |
| *(optional)* Supabase project | Saves a run history; without it the app says "History is off" | supabase.com |

No API keys are stored in the image. If you want someone else to run the deployment
for you, the least-privilege service account needs:
`roles/run.admin`, `roles/cloudbuild.builds.editor`, `roles/artifactregistry.writer`,
`roles/storage.admin`, `roles/iam.serviceAccountUser`.

### Build and deploy

The records and models in `data/` and `artifacts/` are stored with Git LFS. Materialise
them before building, otherwise the build succeeds with pointer files inside and every
request fails at runtime:

```bash
git lfs install && git lfs pull
ls -la artifacts/model.joblib   # ~1.1 MB, not a 130-byte pointer
```

One command after `gcloud auth login`:

```bash
PROJECT_ID=your-project-id bash deploy/cloudrun.sh
```

The script enables the APIs, creates the Artifact Registry repository if needed, builds
the image in Cloud Build and deploys it, then prints the service URL. The same steps by
hand:

```bash
export PROJECT_ID=your-project-id
export REGION=europe-west1
gcloud config set project "$PROJECT_ID"

# One-time: container registry for the image.
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com
gcloud artifacts repositories create pvc-scout \
  --repository-format=docker --location="$REGION"

# Build the image in the cloud (no local Docker required).
gcloud builds submit \
  --tag "$REGION-docker.pkg.dev/$PROJECT_ID/pvc-scout/app:latest" \
  --file deploy/Dockerfile .

# Deploy it.
gcloud run deploy pvc-scout \
  --image "$REGION-docker.pkg.dev/$PROJECT_ID/pvc-scout/app:latest" \
  --region "$REGION" \
  --allow-unauthenticated \
  --port 8080 \
  --memory 1Gi --cpu 1 \
  --concurrency 8 \
  --timeout 300 \
  --min-instances 0 --max-instances 2 \
  --set-env-vars PVC_LOG_LEVEL=INFO,PVC_RATE_LIMIT=60
```

The command prints the service URL. That URL is the public app: opening it gives the
Overview, and **Analyser → Analyse** runs the real pipeline.

Cost control: `--max-instances 2` caps a traffic spike; the in-process rate limiter
(`PVC_RATE_LIMIT` requests per `PVC_RATE_WINDOW` seconds per client) caps a single
abusive client. Both live in the API and need no extra service.

### Post-deploy checks

```bash
URL=https://pvc-scout-xxxxx.run.app
curl -s -o /dev/null -w '%{http_code}\n' "$URL/"                      # 200
curl -s "$URL/api/records" | head -c 120                              # record index
curl -s -X POST "$URL/api/analyze" \
  -H 'content-type: application/json' -d '{"record":"200"}'           # ~4 s, real result
curl -s -F "file=@ecg.csv" -F fs=360 -F units=mV "$URL/api/analyze-upload"
```

Then open the URL in a browser, run record 200, and confirm the verdict card reads
31.9% predicted / 31.7% reference. Upload a real single-lead CSV to exercise the
upload path.

## Alternative: Render (no CLI, no local Docker)

`render.yaml` at the repo root describes the same image.

1. Create a Render account and connect GitHub.
2. **New → Blueprint**, pick `gaelopr/pvc-scout`, apply.

Render's free plan sleeps after 15 minutes idle, so the next visit pays a ~30–60 s
cold start. No environment variables or secrets are needed.

Memory: Render gives 512 MB on both free and starter plans, and this image runs Node
plus a scipy/scikit-learn process. It fits most reads but a large upload can push it
over; if you see restarts, move to a 2 GB plan or use Cloud Run with `--memory 1Gi`
(the recommended path).

## Alternative: Fly.io

`fly launch` with `deploy/Dockerfile`, then `fly deploy`. Machines can scale to zero;
a card is required and usage is billed by the second.

## Wiring the public URL into the site

After the URL exists, replace the two `https://codespaces.new/gaelopr/pvc-scout`
links in `docs/index.html` (hero and "Run it") and the two in `README.md` with the
service URL, then push: the Pages workflow republishes the site. The Pages page stays
the project's front door; the Cloud Run URL is the actual app.

## Notes and limits

- **Data**: the image ships the 22 held-out records and the evaluated artefacts
  (`data/`, `artifacts/`, ~115 MB, Git LFS). Uploaded files are processed in memory
  and never written to disk.
- **State**: analyses are cached in process memory (last few runs) so the strip
  endpoint can page through a result. A new instance starts empty; that is why the
  strip request can carry the threshold and rebuild.
- **History** is optional and only appears when `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` are set. Add them with
  `gcloud run services update pvc-scout --update-env-vars ...` or as Render secrets.
- **Rate limiting** is per client. In this topology the API only listens on
  loopback, so it trusts the `X-Forwarded-For` header the Next.js proxy adds
  (`PVC_TRUST_PROXY=1`). Never expose port 8000 directly while that is set.
- **Not a medical device.** The deployed app keeps the same disclaimers and the
  record-117 pacing warning as the local build.
