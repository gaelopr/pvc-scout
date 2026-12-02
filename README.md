<p align="center"><img src="assets/logo.svg" width="120" alt="PVC Scout logo: a narrow heartbeat followed by a wide ventricular ectopic beat in red"></p>

# PVC Scout — estimating ventricular ectopic burden from one ECG lead

**AI for Medicine: A Global Student Hackathon on the Future of Care**

[![CI](https://github.com/gaelopr/pvc-scout/actions/workflows/ci.yml/badge.svg)](https://github.com/gaelopr/pvc-scout/actions/workflows/ci.yml)
[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/gaelopr/pvc-scout)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/gaelopr/pvc-scout)


A pipeline that finds ventricular ectopic beats (PVCs) in a single-lead ECG and reports
PVC burden — the percentage of beats that are ventricular — in the unit cardiologists
actually use. It is evaluated on 22 patients the model never saw, against two clinical
rules and two simpler models, with bootstrap confidence intervals and a documented
failure analysis.

![Example held-out record](reports/figures/example_strip.png)

**Screenshots from the running app** — every number is computed live by the Python service, not
staged. An 84 s silent screen recording of the same flow is published as a GitHub release asset:
[`pvc-scout-demo.mp4`](https://github.com/gaelopr/pvc-scout/releases/download/demo-v1/pvc-scout-demo.mp4)
(release [`demo-v1`](https://github.com/gaelopr/pvc-scout/releases/tag/demo-v1)); the narration
script cued to its timeline is in [`demo/voiceover-script.md`](demo/voiceover-script.md). The
screens below show those screens and that live output.

<table>
  <tr>
    <td width="50%" valign="top"><img src="assets/screenshots/overview.png" alt="Overview" width="100%"><br><strong>Overview</strong> — headline metrics, quick run, recent analyses</td>
    <td width="50%" valign="top"><img src="assets/screenshots/analyser.png" alt="Analyser" width="100%"><br><strong>Analyser</strong> — record 200: 31.9% predicted vs 31.7% reference burden</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="assets/screenshots/records.png" alt="Records" width="100%"><br><strong>Records</strong> — the 22 held-out patients</td>
    <td width="50%" valign="top"><img src="assets/screenshots/cohort.png" alt="Cohort" width="100%"><br><strong>Cohort</strong> — every record re-scored at any threshold</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="assets/screenshots/evaluation.png" alt="Evaluation" width="100%"><br><strong>Evaluation</strong> — held-out metrics and model comparison</td>
    <td width="50%" valign="top"><img src="assets/screenshots/method.png" alt="Method & limits" width="100%"><br><strong>Method & limits</strong> — pipeline, harms, what breaks</td>
  </tr>
</table>

Captured at 1440×900 from the local stack (Next.js + FastAPI) with Playwright; the screenshots
are in [`assets/screenshots/`](assets/screenshots).

---

## Try it

**Live demo:** deploy the backend to Render and the frontend to Vercel in two clicks
(see [Deploy](#deploy)). Until then, run it locally in under a minute:

```bash
git clone https://github.com/gaelopr/pvc-scout.git
cd pvc-scout
docker compose up --build   # web on :3000, inference API on :8000
```

Or open the repo in **GitHub Codespaces** (badge above) and run:

```bash
python -m uvicorn api.main:app --host 127.0.0.1 --port 8000   # terminal 1
cd web && npm run dev                                          # terminal 2
```

All numbers come from the evaluated pipeline (`reports/metrics.json`); the web app
re-runs that same pipeline, it does not re-implement it.

### Deploy

1. **Backend (Render, free tier):** click "Deploy to Render" above, or create a
   Web Service from `render.yaml`. It builds the Dockerfile and serves the API.
2. **Frontend (Vercel):** import the repo, set the root directory to `web/`, and add
   the environment variable `PY_API_URL` pointing at your Render URL (e.g.
   `https://pvc-scout-api.onrender.com`).
3. Update `PVC_WEB_ORIGINS` on Render to your Vercel URL so CORS allows it.

Supabase is optional: leave `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` blank to run
without history.

---

## The problem, and who has it

After a heart attack, the fraction of beats that are ventricular ectopic (PVC burden)
is one of the inputs to arrhythmia risk assessment, and PVC burden above roughly 10–15%
also triggers work-up for a PVC-induced cardiomyopathy. Getting that number today usually
means a 24-hour Holter monitor and a tech or cardiologist reading the whole recording.

The bottleneck is attention: a 24-hour recording is ~100,000 beats, and the interesting
minutes are a small fraction of them. In places without Holter services there is no number
at all.

**Who has the problem:** cardiology clinics and Holter reading services with backlogs;
primary-care settings with single-lead or wearable ECG and no reader; and patients whose
PVC burden is never quantified because nobody looks at the whole strip.

## What this does

Given a raw single-lead ECG (360 Hz here), it produces, per record:

1. detected R peaks and heart rate;
2. a ventricular-ectopic probability for every beat;
3. PVC burden (%), with the beats that drove the estimate listed for review.

Everything runs on a CPU. One 30-minute record takes ~3–6 s end to end (mean 4.0 s over the
48 records; load, filter, detect, featurise, classify); no GPU and no network at inference.

**Bring your own signal.** The demo also accepts a CSV/TXT of a single lead uploaded in the
browser — any sampling rate ≥ 50 Hz is resampled to 360 Hz, mV or µV — and `src/predict.py`
does the same from the terminal (`--record 208` for a database record, or `--csv ecg.csv
--fs 250 --units uV`), writing one row per beat with its score. Uploaded signals have no
reference labels, so the app reports predicted burden only, and says so.

![Model comparison](reports/figures/model_comparison.png)

---

## Evaluation

**The one requirement of this hackathon is evaluation, so this section is the point of
the project.** Protocol, metric, reference, baselines, and where it breaks follow.

### Data and reference

MIT-BIH Arrhythmia Database v1.0.0 (PhysioNet, open access, ODC-BY 1.0): 48 half-hour
two-lead recordings from 47 subjects, 360 Hz, with beat-by-beat annotations made by two
independent cardiologists with disagreements adjudicated. We use the MLII lead (the first
channel in 44/48 records; see limitations).

* 108,658 annotated beats used in total; 7,236 are ventricular ectopic (`V`/`E`).
* Fusion beats (`F`) are excluded from training and scoring (label ambiguity, see limitations).

### Split (fixed before any test number was computed)

Inter-patient split of de Chazal et al. (2004), which is the standard way to avoid the
patient-leakage inflation of random beat splits:

| Split | Records | Beats | PVCs |
|---|---|---|---|
| Train | 17 DS1 records | 39,921 | — |
| Validation (threshold tuning only) | 106, 112, 116, 124, 201 (drawn from DS1 with seed 20261201) | 10,469 | — |
| **Test (scored once)** | 22 DS2 records | **49,225** | **3,182 (6.46%)** |

The four AAMI-excluded paced records (102, 104, 107, 217) are never scored. Record 202 is
the same subject as 201 (PhysioNet directory); because 201 is in train, we also report the
test result with 202 removed.

### Metric and measurement method

Primary metric, beat level on held-out patients: **sensitivity, PPV and F1 for the
ventricular-ectopic class**, plus **per-record PVC-burden MAE in percentage points**
(predicted burden − reference burden, averaged over the 22 test records). Burden is
computed over beats that were both detected and labelled, which isolates classification
error from detection error; the detector's own error is reported separately.

Uncertainty: 2,000 bootstrap resamples **over records** (not beats), 95% percentile
intervals. Resampling beats would pretend that beats from one patient are independent.

Reproduce:

```bash
# Python 3.12 (tested on 3.12.10, Windows 11); pinned versions in requirements.txt
pip install -r requirements.txt
python src/download_data.py            # ~100 MB from PhysioNet
python src/run_pipeline.py             # builds artifacts/beats_*.npz  (~6 min)
python src/train_eval.py               # writes reports/metrics.json + figures
streamlit run src/app.py               # interactive demo
```

### Web app (Next.js + TypeScript + Tailwind, Supabase for history)

The same pipeline is served to a browser UI. Nothing is re-implemented in
JavaScript: Next.js calls a small FastAPI service that imports `src/ecgpipe.py`
and `artifacts/model.joblib`, so the interface shows the pipeline the numbers
above were measured on.

```bash
pip install -r api/requirements.txt
python -m uvicorn api.main:app --host 127.0.0.1 --port 8000   # inference

cd web && npm install && npm run dev                          # UI on :3000
```

Supabase stores a history of runs when `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` are set in `web/.env.local` (schema in
`web/supabase/schema.sql`). It is optional and never in the inference path.
Details: [`web/README.md`](web/README.md).

The UI includes a **cohort** view that re-scores all 22 held-out records at any
threshold (sensitivity/PPV/burden-error trade-off, per-record table, CSV) and a
Markdown report export per run. It calls `POST /cohort` on the service, which
scores `artifacts/beats_detected.npz` — the same matrix behind the table above,
so the shipped operating point reproduces those numbers exactly.

API: `POST /analyze`, `POST /analyze-upload`, `POST /strip`, `POST /cohort`,
`GET /metrics`, `GET /records`, `GET /health` (interactive docs at `/docs`).
Service tests: `pip install -r api/requirements-dev.txt && python -m pytest`.

Seeds, split membership, thresholds and every per-record number are written to
`reports/metrics.json`, `reports/protocol.json` and `reports/per_record_test.csv`.

### Results (held-out DS2, 22 unseen patients)

| Model | Features | Sensitivity | PPV | F1 | Burden MAE |
|---|---|---|---|---|---|
| **gbdt_all** | 20 (timing + morphology) | **0.991** | 0.788 | **0.878** | 1.83 pp |
| logreg_all | 20 | 0.981 | 0.795 | 0.878 | **1.45 pp** |
| gbdt_no_template (ablation) | 18, minus template similarity | 0.989 | 0.598 | 0.746 | 4.19 pp |
| prematurity_rule (clinical heuristic) | RR shortening only | 0.895 | 0.526 | 0.663 | 5.06 pp |
| logreg_rr | 8 timing only | 0.789 | 0.453 | 0.576 | 7.14 pp |
| qrs_width_rule (clinical criterion) | QRS width only | 0.546 | 0.164 | 0.253 | 17.22 pp |

95% CIs for `gbdt_all`: sensitivity 0.982–0.996, PPV 0.515–0.917, F1 0.678–0.953,
burden MAE 0.70–3.43 pp. The PPV interval is wide on purpose: per-record PPV ranges from
0 to 1.0, and that spread is the honest result.

**What the comparisons mean**

* A single clinical feature (QRS width) is a bad PVC detector here (F1 0.253): ventricular
  beats are not always wide, and wide beats include bundle-branch block and paced beats.
  The width rule is exactly the kind of "obvious" baseline that makes a model look good,
  so it is tuned on validation like everything else.
* Timing alone (prematurity) gets F1 0.663 — real signal, not enough.
* **Morphology adds 0.30 F1** over the timing-only logistic regression (0.576 → 0.878), and the
  per-patient template features add 0.13 F1 over the same model without them (0.746 → 0.878).
* A logistic regression with the same features matches gradient boosting on F1, so the
  gain is in the features, not in the model class. That is the honest reading.

**Detection is measured too.** The QRS detector (Pan–Tompkins style, our own
implementation) is evaluated against the cardiologist marks over all 48 records:
sensitivity **0.9966**, PPV **0.9856** on 108,658 beats. Worst records: 207 (PPV 0.831),
208 (0.872), 108 (0.884) — all heavy artifact or paced.

**Error decomposition.** Re-running the same classifier on annotated R peaks instead of
our detections gives PPV 0.857 vs 0.788 (sensitivity 0.990 vs 0.991). So roughly a third
of the remaining false positives come from the detector, not the classifier.

**Leakage check.** Dropping record 202 (same subject as training record 201): sensitivity
0.991, PPV 0.791. The result does not depend on that pair.

### Where this stops being useful — failure analysis

The 850 false-positive beats are not spread evenly. Three records produce most of the damage:

| Record | Reference PVC burden | Predicted | What is happening |
|---|---|---|---|
| 117 | 0.0% | 15.1% | fully paced rhythm: paced beats look ventricular, and the model has almost no paced beats in training |
| 105 | 1.6% | 9.3% | multiform ventricular beats + baseline artifact |
| 222 | 0.0% | 4.1% | wide, paced/aberrant complexes |

**Rule of thumb for this model:** on non-paced, reasonably clean single-lead ECG it finds
PVCs at ~0.99 sensitivity; on paced rhythms it invents a burden that is not there. Any
deployment must detect pacing first and refuse the estimate, which this version does not do.
Small numbers of false positives also appear on seven zero-PVC records (103, 113, 123, 212,
232 and the two above), so a zero is not evidence of a zero.

---

## Who benefits, and who could be harmed

**Benefits.** A Holter reading service could triage recordings by predicted burden instead
of reading them in order, and review only the flagged beats — the clinical number without
the 100,000-beat scan. A low-resource clinic with a single-lead device and no cardiologist
gets a quantified PVC burden instead of "there are some extra beats in there".

**Harms.** A false negative hides a high burden in exactly the patient who needs follow-up;
a false positive creates anxiety, extra visits, and in the wrong hands an unnecessary
antiarrhythmic. The failure mode above is the dangerous one: a pacemaker patient gets a
15% PVC burden that does not exist. Every output is a research estimate, must be reviewed
by a clinician, and must never be used to start, stop or change treatment. This is not a
diagnostic device and has no regulatory clearance.

## Limitations

* **Single lead, one database.** MLII only; V1 carries bundle-branch information this model
  never sees. MIT-BIH is 47 patients recorded 1975–1979, deliberately enriched for hard
  arrhythmias — a test bed, not a population sample.
* **Lead mismatch.** Four records have no MLII; we fall back to channel 0 (`V5`/`V2`), which
  changes morphology without warning to the model.
* **Paced rhythms and fusion beats break it**, as quantified above. `F` (fusion) beats are
  excluded rather than modelled.
* **Probabilities are not calibrated.** The operating threshold is 0.015 because the
  classifier is trained with balanced class weights; only the ranking, not the score, is
  meaningful. A calibrated version would need a held-out calibration set per site.
* **No external validation.** Everything reported is within MIT-BIH. No prospective
  deployment, no second dataset, no demographic subgroup analysis.
* **Detector edge cases.** 0.34% of beats are missed, concentrated in records with artifact
  or pacing; misses propagate into the burden estimate.
* **Burden is conditional on detection** (denominator = labelled detected beats), which
  flatters burden accuracy slightly; the unconditional number would fold in detector error.

## What I would do with another month

1. External validation on PTB-XL and the CPSC-2021 multi-lead data; report the same table
   there, including by age/sex subgroup.
2. A paced-beat class and a "refuse to score" path — the 117 failure is a known, fixable
   architecture problem, not a tuning problem.
3. Probability calibration (isotonic on a held-out calibration split) so the threshold is
   a clinical decision rather than a ranking artefact.
4. Two-lead morphology and a beat-sequence model (bigeminy/trigeminy are timing patterns a
   per-beat classifier cannot represent).
5. Prospective reader study: does a flagged-minutes view change how fast a tech reaches the
   same PVC burden as a full Holter read?

## Repository layout

```
src/ecgpipe.py        filters, QRS detector, beat features, annotation matching
src/download_data.py  PhysioNet download (~73 MB), cached
src/run_pipeline.py   builds beat datasets for all 48 records (detected + oracle peaks)
src/train_eval.py     splits, models, baselines, bootstrap CIs, figures, metrics.json
src/app.py            Streamlit demo: held-out records + uploaded CSV, live inference
src/predict.py        CLI scorer for one record or one CSV file
api/                  FastAPI service behind the web app (no model code of its own)
web/                  Next.js + TypeScript + Tailwind interface, Supabase history
demo/voiceover-script.md  narration script cued to the demo video timeline
assets/               logo.svg (vector), logo.png (1024 px, thumbnail), screenshots/ (the app, live)
reports/              metrics.json, per-record CSVs, figures (regenerated by train_eval)
```

## Attribution

* **Data:** Moody GB, Mark RG. *The impact of the MIT-BIH Arrhythmia Database.* IEEE Eng in
  Med and Biol 20(3):45–50, 2001. PhysioNet, https://physionet.org/content/mitdb/1.0.0/,
  ODC-BY 1.0. Reference beat labels are the database's cardiologist annotations.
* **Method:** Pan J, Tompkins WJ. *A real-time QRS detection algorithm.* IEEE TBME 32(3),
  1985 (detector, re-implemented here). de Chazal P, O'Dwyer M, Reilly RB. *Automatic
  classification of heartbeats using ECG morphology and heartbeat interval features.*
  IEEE TBME 51(7), 2004 (inter-patient DS1/DS2 split). Gulshan et al., JAMA 2016 and
  Rajpurkar et al., 2017 informed the evaluation framing (held-out set, error in clinical
  units, stated failure cases).
* **Assets:** the logo in `assets/` is original work for this project — one rhythm strip with
  the PVC drawn wider, slurred and early, which is what the classifier is looking for. No icon
  set, no stock art.
* **Libraries:** NumPy, SciPy (`butter`/`sosfiltfilt`/`iirnotch`), scikit-learn
  (`HistGradientBoostingClassifier`, `LogisticRegression`), wfdb (PhysioNet I/O),
  pandas, Matplotlib, Streamlit, joblib.
* **AI disclosure:** written with **Freebuff** (the Codebuff coding agent, running an
  OpenAI/Anthropic-class model). It drafted the modules, the evaluation harness, this README,
  `SUBMISSION.md` and the demo voiceover script from the author's specification. The author
  chose the task, the protocol, the baselines and the thresholds, ran the pipeline, and
  reviewed the outputs. No number in this README is quoted from a model output — all come
  from `reports/metrics.json`, produced by `src/train_eval.py`.

## Licence

Code MIT (see [`LICENSE`](LICENSE)). Derived data and figures follow the MIT-BIH ODC-BY 1.0
attribution requirement. The database itself is not relicensed or redistributed here — `data/`
is gitignored and `src/download_data.py` fetches it from PhysioNet under its own terms.
