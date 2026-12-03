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
| **Northflank Sandbox** | $0 (up to $20/month of resources) | Free plan still asks for a payment method to prevent abuse | Always on, never sleeps | `nf-compute-50` (0.5 vCPU, 1 GB) is $12 of the credit |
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

## Free and always on: Northflank Sandbox

Northflank's free Sandbox gives up to $20/month of resources across 2 services and
never sleeps — the only free plan that keeps this app warm. Its pricing page still
asks for a payment method to prevent abuse, but usage inside the credit is not billed.

**Deploy the image, not the repo.** Northflank builds from a shallow git clone and
does not run Git LFS, so a Dockerfile build there gets pointer files and stops at the
`Build context has Git LFS pointers` guard. `.github/workflows/image.yml` builds the
same `deploy/Dockerfile` in GitHub Actions (where `lfs: true` materialises the model
and the records) and publishes `ghcr.io/gaelopr/pvc-scout:latest`.

1. Push to `main` (or run the workflow by hand), then wait for **Build deployment
   image** to go green under Actions. It runs on a public repo's free minutes.
2. In GitHub → **Packages** → `pvc-scout` → settings, set the package visibility to
   **Public**, so Northflank can pull it without credentials.
3. Northflank: **Create → Service → Deploy from image**, image path
   `ghcr.io/gaelopr/pvc-scout:latest`. Region close to you.
4. Plan `nf-compute-50` (0.5 vCPU, 1 GB RAM, $12/month of the $20 credit). The app
   sits around 100–150 MB at rest, so 512 MB also works if you prefer `nf-compute-20`.
5. Port: internal **8080**, protocol **HTTP**, public. Health check **HTTP `/`**.
6. Environment: `PVC_LOG_LEVEL=INFO`, `PVC_RATE_LIMIT=60`. Nothing else — no secrets.

Northflank assigns a public HTTPS URL of the form
`http--pvc-scout--xxxx.code.run`. That is the address to paste into `docs/index.html`
and `README.md`, and it is what the site links to as the live app.

If the service logs `Unauthorized` while pulling, the package is still private: either
make it public as in step 2, or save a GHCR credential (GitHub username + a token
with `read:packages`) and attach it to the service.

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
