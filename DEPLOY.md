# Deploy PVC Scout as a public app

Goal: one HTTPS URL where anyone can open the UI, run a held-out record or upload a
single-lead ECG, and get a real result — with no machine of yours running and no
Codespaces session.

**Live instance: <https://pvc-scout-tech.onrender.com/>** (Render free plan, image
`ghcr.io/gaelopr/pvc-scout:latest`). It sleeps after 15 minutes idle; the first request
after that takes about a minute to wake.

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

## The route: Render free, from the published image

Render's free web service costs $0, **does not ask for a card**, and can run a prebuilt
image straight from a registry. That removes the two things that make this app awkward
to host: the Docker build needs Git LFS for `artifacts/model.joblib` and `data/mitdb/`
(~115 MB), and a free container has no time to compile anything.

`ghcr.io/gaelopr/pvc-scout:latest` is already built and public. GitHub Actions checked
out the repo with `lfs: true`, ran the guard in `deploy/Dockerfile`, and pushed the
result; Render only pulls and runs it.

**What you give up:** the free instance sleeps after 15 minutes idle and takes about a
minute to wake, gets 512 MB and 0.1 CPU, and Render may restart it at any time. The
first visitor after a quiet period waits for the wake-up. That is the whole cost of
"no card".

## What you need

| Item | Why | Where |
|---|---|---|
| Render account, signed in with GitHub | Owns the service | render.com |
| This repository | The Blueprint lives at its root | github.com/gaelopr/pvc-scout |
| Nothing else | No secrets, no database, no card | — |

## 1. Confirm the image is there

<https://github.com/gaelopr/pvc-scout/actions/workflows/image.yml> should have a green
run on `main`, and the package should be public:
<https://github.com/gaelopr/pvc-scout/pkgs/container/pvc-scout> → *Package settings* →
visibility **Public**. (If it is private, Render's pull fails with `Unauthorized`; either
make it public or add a registry credential in Render → Account → Registry Credentials
and reference it from `render.yaml`.)

## 2. Create the service

**Blueprint (recommended).** Render Dashboard → **New → Blueprint** → pick
`gaelopr/pvc-scout` → **Apply**. `render.yaml` already sets:

| Setting | Value |
|---|---|
| Runtime | image |
| Image | `ghcr.io/gaelopr/pvc-scout:latest` |
| Plan | Free |
| Health check | `GET /` |
| Env | `PVC_LOG_LEVEL=INFO`, `PVC_RATE_LIMIT=40` |

**By hand, if you prefer the dashboard form.** New → **Web Service** → **Existing
Image** → URL `ghcr.io/gaelopr/pvc-scout:latest` → name `pvc-scout`, region near you,
Plan **Free**, health check path `/`, add the two env vars above. Render pulls the
image and starts the first deploy; the app reads `$PORT`, which Render sets, and
`start.sh` binds to `0.0.0.0` with the API on loopback.

The service URL is `https://pvc-scout.onrender.com`, or with a suffix if that name is
taken. It is printed at the top of the service page.

### If Render refuses the image runtime

Some older accounts only show Docker builds. Fall back to **New → Web Service →
Language: Docker**, Dockerfile path `deploy/Dockerfile`, context `.`. That build needs
Render to materialise Git LFS during the clone; the guard added to the Dockerfile fails
the build with a clear message if it does not, so a broken deploy never reaches
production. The image route above is still the one to prefer.

## 3. Post-deploy checks

```bash
URL=https://pvc-scout.onrender.com          # allow ~60 s for the first wake-up
curl -s -o /dev/null -w '%{http_code}\n' "$URL/"                    # 200
curl -s "$URL/api/records" | head -c 120                             # record index
curl -s -X POST "$URL/api/analyze" \
  -H 'content-type: application/json' -d '{"record":"200"}'          # ~4 s, real result
curl -s -F "file=@ecg.csv" -F fs=360 -F units=mV "$URL/api/analyze-upload"
```

Then open the URL in a browser, run record 200, and confirm the verdict card reads
31.9% predicted / 31.7% reference. Upload a real single-lead CSV to exercise the upload
path.

A 502 or a timeout on the very first request is the free instance waking up; retry once
before reading anything into it. The deploy log shows `uvicorn` becoming healthy and
then `node server.js`.

## 4. Updating the app

A push to `main` that touches `api/`, `src/`, `web/`, `data/`, `artifacts/` or `deploy/`
rebuilds and pushes `:latest` (and `:<sha>`), and `.github/workflows/image.yml` then calls
the service's Deploy Hook, so Render pulls the new image and redeploys on its own. No
Manual Deploy step is needed once the hook is wired.

**One-time setup.** In the Render dashboard, open the service → **Settings → Deploy Hook**,
copy the URL, and add it to the GitHub repository as the secret `RENDER_DEPLOY_HOOK`
(Settings → Secrets and variables → Actions). The hook URL is a credential: do not commit
it, and regenerate it in Render if it leaks. While the secret is unset, the workflow
skips the hook and the deploy stays manual.

Image-backed services cannot use Render's "After CI Checks Pass" auto-deploy, so the
hook fires as soon as the image is pushed, independent of the test jobs. If you want
the deploy gated on CI, move the hook call into a `workflow_run` job that waits for the
`CI` workflow to succeed on `main`.

To pin a version instead of tracking `latest`, put the commit tag in `render.yaml`
(`ghcr.io/gaelopr/pvc-scout:<sha>`); a Blueprint change redeploys automatically. Rolling
back is the same move with an older tag.

## 5. Wiring the public URL into the site

The live URL is <https://pvc-scout-tech.onrender.com/>. It is already wired into the three
CTAs in `docs/index.html` (header, hero, closing) and the two in `README.md`; pushing to
`main` republishes the project site, which stays the front door while the Render URL is the
app itself. If the service is renamed or replaced, update those five links.

## Notes and limits

- **Data**: the image ships the 22 held-out records and the evaluated artefacts
  (`data/`, `artifacts/`, ~115 MB, Git LFS in the repo). Uploaded files are processed in
  memory and never written to disk.
- **State**: analyses are cached in process memory (last few runs) so the strip endpoint
  can page through a result. A new instance starts empty; that is why the strip request
  can carry the threshold and rebuild.
- **Memory**: 512 MB is enough for normal reads (the API sits near 30 MB RSS after a
  full 30-minute record). A very large upload is the case to watch; if the service
  restarts under one, move to a paid instance or cap the upload size.
- **History** is optional and only appears when `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` are set. Add them as Render environment variables; they are
  never in the image.
- **Rate limiting** is per client. In this topology the API only listens on loopback, so
  it trusts the `X-Forwarded-For` header the Next.js proxy adds (`PVC_TRUST_PROXY=1`).
  Never expose port 8000 directly while that is set.
- **Always on** costs money and a card: a Render instance with no sleep starts at $7/month.
  The free plan is the no-card path.
- **Not a medical device.** The deployed app keeps the same disclaimers and the
  record-117 pacing warning as the local build.
