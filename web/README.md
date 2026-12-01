# PVC Scout web app

Next.js + TypeScript + Tailwind interface for the PVC Scout pipeline. It is a
front end only: inference runs in the Python service in [`../api`](../api),
which imports the evaluated code in [`../src/ecgpipe.py`](../src/ecgpipe.py)
and the trained bundle in `../artifacts/model.joblib`. No model is
re-implemented in JavaScript, so what you see here is the same pipeline the
numbers in `../reports/` came from.

Supabase stores a history of runs (source, threshold, beat counts, burden). It
is optional and never sits in the inference path.

## Run it

Two processes, from the repository root.

**1. Inference service** (needs `artifacts/model.joblib` and `data/mitdb/`; see
the root README if you have not built them yet):

```bash
pip install -r requirements.txt -r api/requirements.txt
python -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

**2. Web app:**

```bash
cd web
npm install
cp .env.example .env.local     # then edit it
npm run dev
```

Open http://localhost:3000. It analyses held-out record 200 on load, which
takes a few seconds the first time (the service loads and caches the record).

## Environment

| Variable | Purpose |
|---|---|
| `PY_API_URL` | Loopback address of the Python service. Defaults to `http://127.0.0.1:8000`. |
| `SUPABASE_URL` | Supabase project URL. Leave blank to run without history. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used by the route handlers. Never expose it to the browser. |

## Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Run [`supabase/schema.sql`](supabase/schema.sql) in the SQL editor.
3. Put the project URL and the **service role** key in `.env.local`.

RLS is enabled with no policies, so the public anon key can read nothing; only
the server route handlers (using the service-role key) touch the table. If the
two variables are missing, analysis still works and the sidebar says history is
off.

## Layout

```
app/page.tsx                 Overview: headline metrics, quick run, recent runs
app/analyse/page.tsx         Analyser: record/upload controls, charts, flagged beats
app/records/page.tsx         The 22 held-out records, sortable and filterable
app/evaluation/page.tsx      Held-out metrics, model comparison, failure cases
app/method/page.tsx          Pipeline, harms, limitations, attribution
app/api/metrics/route.ts     proxies reports/metrics.json
app/api/records/route.ts     proxies reports/per_record_test.csv
app/api/analyze/route.ts     POST a held-out record id
app/api/analyze-upload/route.ts  POST a CSV/TXT upload
app/api/strip/route.ts       POST a 12-second window of the signal
app/api/history/route.ts     GET recent runs from Supabase
components/app/              app shell, shared analysis state, command palette
components/ui/               design-system primitives, icons, toasts
components/analyse/          burden chart, ECG strip, flagged-beat table
components/views/            the five screens
lib/                         types, formatting, Python client, Supabase helpers
```

## Interaction notes

- `⌘K` / `Ctrl+K` (or `/`) opens the command palette: navigate, jump to any
  held-out record, copy the current analysis link, reset the threshold.
- Analyses live in one provider above the routes, so moving between pages does
  not re-run the pipeline. The last record and threshold are kept in
  `sessionStorage`, and `/analyse?record=117` is a direct link to a run.
- The burden chart and ECG strip are interactive: hover for per-minute values
  and per-beat probabilities; `←`/`→` step the 12-second window.
- The flagged-beat table and the records table sort, filter, paginate and export
  from the data already on screen.
- Charts are hand-drawn SVG rather than a charting dependency; there is no UI
  framework beyond Tailwind, React and `@supabase/supabase-js`.
- Toasts confirm every run, export and copy; skeletons cover the first load and
  every in-flight analysis; errors are shown inline with the reason from the
  Python service.

## Checks

```bash
npx tsc --noEmit
npm run build
```
