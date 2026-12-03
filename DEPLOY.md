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

## Which hosts are actually free

All of these run this same `deploy/Dockerfile`; the app does not care where it lives.

| Host | Cost | Card | When idle | Resources |
|---|---|---|---|---|
| **Northflank Sandbox** | $0 (up to $20/month of resources) | No | Always on, never sleeps | 0.1–0.5 vCPU / 0.5–1 GB fits the credit |
| **Render** (free plan) | $0 | No | Sleeps after 15 min, ~1 min to wake | 512 MB, 0.1 CPU |
| **Google Cloud Run** | $0 inside the free tier | Yes, billing must be enabled | Scales to zero, 3–8 s cold start | You choose; 1 GiB is plenty |

So yes, there is a free route with no card: **Render** (already described by
`render.yaml`, two clicks in their dashboard) or **Northflank Sandbox**, which is the
only free plan that keeps the service warm around the clock.

What is *not* free anymore, despite older tutorials: Koyeb (card + $29 hold since
February 2026), Hugging Face Docker Spaces (need a paid PRO plan; only static Spaces
are free), Fly.io (free allowances ended 2024) and Heroku (ended 2022).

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

## Free, no card: Render (no CLI, no local Docker)

`render.yaml` at the repo root describes the same image.

1. Create a Render account and connect GitHub.
2. **New → Blueprint**, pick `gaelopr/pvc-scout`, apply.

Render's free plan sleeps after 15 minutes idle, so the next visit pays a ~30–60 s
cold start. No environment variables or secrets are needed. Render materialises Git
LFS when it clones the repo, and the Dockerfile now refuses to build if it ever gets
pointer files instead, so a broken deploy fails at build time with a clear message.

Memory: Render gives 512 MB on both free and starter plans. The API process stays
around 30 MB RSS after a full 30-minute record, so 512 MB is enough for normal reads;
a very large upload is the case to watch. If you see restarts, move to a 2 GB plan or
use Cloud Run with `--memory 1Gi`.

## Free, no card, always on: Northflank Sandbox

Northflank's free Sandbox gives up to $20/month of resources on 2 services, and its
services do not sleep — the only free plan that keeps this app warm.

1. Create a Northflank account (no card) and connect GitHub.
2. **Create → Service → Build from repository**, pick `gaelopr/pvc-scout`.
3. Build type **Dockerfile**, path `deploy/Dockerfile`, build context `/`.
4. Port **8080**, protocol HTTP, public. Health check path `/`.
5. Resources: 0.1–0.25 vCPU and 512 MB–1 GB stay inside the monthly credit; the app
   needs roughly 100–150 MB at rest. Add `PVC_LOG_LEVEL=INFO` and
   `PVC_RATE_LIMIT=60` as environment variables.

If its build does not materialise Git LFS, the Dockerfile stops with
`Build context has Git LFS pointers`; push the files without LFS for that host, or
build the image somewhere with the objects present and let Northflank pull the image.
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
