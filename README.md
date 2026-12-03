<p align="center"><img src="docs/assets/logo.png" width="300" alt="PVC Scout — AI for cardiac insight: an ECG trace inside a magnifying glass"></p>

<h1 align="center">PVC Scout</h1>

<p align="center"><strong>Ventricular ectopic burden, measured from one ECG lead.</strong><br>
A screening estimate of PVC burden with the held-out evaluation attached to every number.</p>

<p align="center">
  <a href="https://gaelopr.github.io/pvc-scout/"><strong>Open the project site →</strong></a>
  &nbsp;·&nbsp;
  <a href="https://pvc-scout-tech.onrender.com/">Open the analyser</a>
  &nbsp;·&nbsp;
  <a href="#evaluation">Evaluation</a>
  &nbsp;·&nbsp;
  <a href="#limitations">Limits</a>
</p>

<p align="center"><em>Research prototype — estimates for review, not a diagnosis.</em></p>

One ECG lead in, an auditable PVC burden out. The pipeline finds ventricular ectopic
beats, reports the percentage of beats that are ventricular, and lists the beats and
minutes behind that number. It is scored on 22 patients the model never saw, against two
clinical rules and two simpler models.

| Held-out DS2, 22 unseen patients | Sensitivity | PPV | F1 | Burden MAE |
|---|---|---|---|---|
| **gbdt_all** (20 features) | **0.991** | 0.788 | **0.878** | 1.83 pp |
| logreg_all (20 features) | 0.981 | 0.795 | 0.878 | **1.45 pp** |

![Example held-out record](reports/figures/example_strip.png)

## How it fits together

```
ECG file (CSV/TXT)  ·  MIT-BIH record
          │
          ▼
  FastAPI :8000  ──►  src/ecgpipe.py  ──►  artifacts/model.joblib
          │            filter · QRS detect · 20 features · classify
          ▼
  Next.js :3000  ──►  verdict · burden · flagged beats · Markdown report
```

Nothing is re-implemented in JavaScript: the interface calls the same Python code and
weights the evaluation was run on, so the screen cannot drift from the reported numbers.

| Overview | Reading queue |
|---|---|
| ![Overview with the pending reading queue](assets/screenshots/overview.png) | ![Records as a visual reading queue](assets/screenshots/records.png) |

Captured from the running stack (Next.js + FastAPI), not staged.

---

## Try it

**[Project site → gaelopr.github.io/pvc-scout](https://gaelopr.github.io/pvc-scout/)** — the
public entry point: what it does, the evaluation, the limits, and the button that opens the
live analyser.

**[Open the analyser →](https://pvc-scout-tech.onrender.com/)** The hosted instance is the
same image as `deploy/Dockerfile`: FastAPI on loopback, Next.js in front. It runs on a free
512 MB instance, sleeps after 15 minutes idle and takes about a minute to wake, so the first
load can be slow.

**No recording to hand?** [`web/public/samples/pvc-scout-sample-3min.csv`](web/public/samples/pvc-scout-sample-3min.csv)
is a 1.1 MB, three-minute single lead at 360 Hz in mV, cut from MIT-BIH record 233 — not one of
the 22 held-out records — with a commented header stating the rate and units. Upload it as it
is, with the default 360 Hz and mV: the app reads 25.8 % burden with a 95 % interval of 21.6–29.0 %
and no reliability gate fires. Because it sits in `web/public/samples/`, the deployed app also
serves it at `/samples/pvc-scout-sample-3min.csv`.

Or run it locally:

```bash
git clone https://github.com/gaelopr/pvc-scout.git
cd pvc-scout
docker compose up --build   # web on :3000, inference API on :8000
```

All numbers come from the evaluated pipeline (`reports/metrics.json`); the web app re-runs
that same pipeline, it does not replay stored results.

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

### What it refuses to report

A classifier always returns a number; the interface has to decide when that number should not
be shown as a burden. Three checks run on every analysis, on the same inputs the model saw:

* **Morphology shift.** The per-patient template is the median beat of the recording. When a
  contiguous stretch of the record has a different beat shape *and* the model reads a much
  higher burden there, the estimate is withheld: the template no longer describes those beats,
  and the template-similarity features (worth 0.13 F1 on their own) are computed against the
  wrong beat. This is what record 117 does, below.
* **Wide, regular complexes.** 50 %+ wide beats (≥ 120 ms) at a near-constant rate is reported
  as a paced-or-ventricular suspicion — a reason to look, never a diagnosis.
* **Signal quality** (uploads). Longest flat run, saturation, powerline hum, amplitude and
  rate. A hard failure refuses to score *before* inference, so a saturated file cannot
  produce a confident-looking 0 %.

Every analysis also carries a **95 % burden interval**, bootstrapped over whole minutes rather
than beats, so a run of bigeminy inside one minute is not counted as 40 independent events.
Every flagged beat lists **what is unusual about it** (robust z-score against the rest of its
own record, with the direction), which is a description of the beat, not a model attribution.
When a gate blocks, the burden is withheld and the strip, the per-minute burden and the flagged
beats stay on screen, so the decision can be checked rather than trusted.

**Gate audit: where the thresholds come from, and what they do.** The morphology-shift thresholds
(template correlation < 0.70, at least 3 minutes, at least 15 % of the beats, at least 8 pp of
burden disparity) were chosen by looking at record 117 — the case the gate exists for. That is
selection on one record, so `tools/audit_gate.py` runs the real pipeline on all 48 MIT-BIH records
and writes `reports/gate_audit.json`:

| Rule (others at the shipped values) | Records withheld |
|---|---|
| shipped rule | **102, 117, 207, 217** (4 of 48) |
| correlation < 0.60 / 0.80 / 0.90 | the same 4 |
| ≥ 2 min / ≥ 5 min | 4 / 3 (207 drops out) |
| ≥ 10 % / ≥ 25 % of beats | 4 / 1 (102 only) |
| disparity ≥ 5 / 12 / 20 pp | the same 4 |

The four conditions together sit on a plateau rather than a knife edge: over the 81 combinations
of the audit grid, 36 withhold four records, 18 withhold three, 27 withhold one, and none withhold
more than four. The extra fires are honest ones: **102** and **217** are paced rhythms (92 % and
68 % of their annotated beats are paced, and both are AAMI-excluded from scoring), and **207** is
the database's own "extremely difficult record" — conduction alternating between LBBB and RBBB,
multiform PVCs, idioventricular rhythm — where the detector is already at its worst (PPV 0.831).

The gate is **not** a pacing detector, and the audit shows it: 104 and 107 are paced and are *not*
withheld, because their morphology is stable enough to pass. It is a morphology-shift check that
happens to catch some paced records. The non-blocked cases also show why all four conditions are
there: 108 has a 7-minute stretch at template correlation 0.03 covering 20 % of its beats, but the
model reads *less* burden inside it, so the disparity condition keeps a real-PVC record from being
withheld; 104 has 5 minutes at 0.60 with only 4.4 pp of disparity; 109 and 111 pass on 3–4 pp.

What this is not: independent validation. The audit covers the same 48 records, including the one
that chose the thresholds. It can show the rule is neither knife-edge nor wildly over-firing; it
cannot show that it generalises to another database, lead or population.

**False alarms on normal rhythm.** A gate that withholds estimates is only worth having if it stays
quiet on ECG with nothing wrong with it. `tools/audit_gate_nsrdb.py` runs the same pipeline and
`reliability.assess` over the MIT-BIH Normal Sinus Rhythm Database (18 subjects, ~24 h Holters, no
arrhythmia annotations) and takes four 30-minute windows per subject — the length of a MIT-BIH
record — at 0, 6, 12 and 18 hours, so night and day are both covered. That is 72 windows of normal
sinus rhythm, all of them scored and gated (`reports/gate_nsrdb.json`):

| Normal-rhythm windows | Withheld by the gate | 95 % CI (exact) |
|---|---|---|
| 72, from 18 subjects | **1 (1.39 %)** | 0.04–7.50 % |

The one fire is not a clean tracing being thrown away. Record 16272 at 6 h is the noisiest window
in the set, and the NSRDB expert annotations agree: 59.2 % of that window's time is marked noisy on
ECG1 and it carries 1023 isolated QRS-like artifacts, against a median 2.56 mV peak-to-peak swing
across the 72 windows (9.25 mV here), QRS amplitude 3.64 mV, local RR variability 0.99, and a
19-minute stretch at template correlation 0.04 where the model reads 72.0 % burden — the exact
picture of a detector following artifact rather than beats. The gate is what stops that number from
being reported. Every window it lets through stays at a
median 0.05 % predicted burden and never above 5.76 %, so the gate is also where the model's one
absurd estimate is caught: **0 of the 71 readable windows were withheld** (95 % upper bound 5.06 %,
and 1 of 18 subjects at subject level, 0.14–27.3 %). One further window (16795, minutes 10–13,
template correlation −0.02 over 15 % of its beats) raised the warning without withholding, because
its burden disparity was 7.9 pp against the 8 pp rule.

What this is not: a measure of missed PVCs. NSRDB has no PVC reference annotations and its channel
is not MLII, so this bounds false alarms only, on 128 Hz Holter-quality signal resampled to 360 Hz.
The windows are not independent — four per subject — one artifact window is enough to make the
interval wide, and a wider sample of databases would be needed before calling 1 in 72 a rate.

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
git clone https://github.com/gaelopr/pvc-scout.git && cd pvc-scout
git lfs pull                           # model + records live in Git LFS (~115 MB)

# Python 3.12 (tested on 3.12.10, Windows 11). requirements.txt pins the exact
# versions these numbers were produced with.
pip install -r requirements.txt
python src/download_data.py            # re-fetches MIT-BIH if data/ is missing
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
`/analyze-upload` takes an optional `request_id`: repeating it with the same bytes
returns the cached run instead of parsing, detecting and scoring again, so the
browser's cold-start retry cannot leave two analyses of one file behind. Reusing
the id with different bytes or sampling rate is rejected (`422`).
Service tests: `pip install -r api/requirements-dev.txt && python -m pytest`.

Seeds, split membership, thresholds and every per-record number are written to
`reports/metrics.json`, `reports/protocol.json` and `reports/per_record_test.csv`.
CI re-fits every model from `artifacts/` on each push (`src/check_readme_metrics.py`)
and fails the build if `metrics.json` or any number quoted here stops matching, so
the text cannot drift from the artefacts.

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

**Calibration, measured.** The scores are not just a ranking. On the same held-out records,
Brier score 0.0041 against 0.0605 for a constant-prevalence predictor, expected calibration
error 0.25 pp (`src/calibrate.py` → `reports/calibration.json`,
`reports/figures/calibration.png`). An isotonic map fitted on the five validation records made
it *worse* (ECE 1.76 pp) because 10,469 beats are not enough to fit a map, so none is shipped.
The honest reading: aggregate calibration is good, the tail bins carry tens of beats each,
per-record calibration is unmeasured, and the 0.015 threshold is still an operating point
chosen for sensitivity rather than a probability of a clinical event.

![Calibration on the held-out records](reports/figures/calibration.png)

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

**Cost, measured on the deployment.** The "~4 s" above is a local number, and the deployed
free instance is slower. `tools/bench_deployment.py` measures the public service (and re-runs
after every deploy; output in `reports/deployment_benchmark.json`). Measured 2026-12-03 on
`https://pvc-scout-tech.onrender.com` (Render free: 0.1 CPU, 512 MB), analysing a different
30-minute record each run so the per-record cache does not flatter the latency:

| | measured |
|---|---|
| First request after 15 minutes idle | 67 s (sleeping instance waking) |
| `GET /api/records` | 0.2–0.5 s |
| `POST /api/analyze`, 30-minute record | p50 **23.4 s**, range 23.3–33.6 s (5 records) |
| Same pipeline locally | ~4 s |

The instance is roughly six times slower than the laptop, which is why the project site pings
the service while a reader is still reading it, and why the analyser retries a cold start by
itself. Neither trick changes the compute cost; both spend the wait before the reader arrives.

### Where this stops being useful — failure analysis

The 850 false-positive beats are not spread evenly. Three records produce most of the damage:

| Record | Reference PVC burden | Predicted | What is happening |
|---|---|---|---|
| 117 | 0.0% | 15.1% | the beat shape changes mid-recording, so the record template stops describing those beats |
| 105 | 1.6% | 9.3% | multiform ventricular beats + baseline artifact |
| 222 | 0.0% | 4.1% | wide, paced/aberrant complexes |

**Rule of thumb for this model:** on a reasonably clean single-lead ECG with one dominant beat
morphology it finds PVCs at ~0.99 sensitivity; when the recording changes morphology (or is
paced), it can invent a burden that is not there.

**What the runtime does about it.** Record 117 is the case the reliability gate was built from,
and it is the only one of the 22 test records the gate withholds: minutes 4–10 have a median
template correlation of 0.31 against 0.98 elsewhere, the model reads 38 % there and 8 % outside,
so the burden is not reported and the evidence stays visible. The stored 15.1 % remains in
`reports/per_record_test.csv` as the ungated number the gate exists for. Paced rhythms are
still only flagged as a suspicion, not detected: the model has almost no paced beats in
training, so a paced recording is a case for a human.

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
* **Calibration is better than this project used to claim, and still not a clinical
  probability.** On the held-out records the scores track observed frequency closely (Brier
  0.0041 against 0.0605 for a constant-prevalence predictor, ECE 0.25 pp; `src/calibrate.py`,
  `reports/calibration.json`). An isotonic map fitted on the five validation records made it
  *worse* (ECE 1.76 pp), so it is not shipped — 10,469 validation beats are not enough to fit
  a map. What remains true: the 0.015 cut is an operating point chosen for sensitivity, the
  tails of the score distribution carry few beats, per-record calibration is not established,
  and the score is not the probability of a clinical event.
* **No external validation.** Everything reported is within MIT-BIH. No prospective
  deployment, no second dataset, no demographic subgroup analysis. The one exception is the
  gate's false-alarm audit on the Normal Sinus Rhythm Database, which measures how often a normal
  recording is withheld — not how many PVCs would be missed on it.
* **Detector edge cases.** 0.34% of beats are missed, concentrated in records with artifact
  or pacing; misses propagate into the burden estimate.
* **Burden is conditional on detection** (denominator = labelled detected beats), which
  flatters burden accuracy slightly; the unconditional number would fold in detector error.

## What I would do with another month

1. External validation on PTB-XL and the CPSC-2021 multi-lead data; report the same table
   there, including by age/sex subgroup.
2. A paced-beat class and a "refuse to score" path — the 117 failure is a known, fixable
   architecture problem, not a tuning problem.
3. Per-site calibration with enough beats to fit it (the five-record attempt is in
   `src/calibrate.py` and failed), so the threshold is a clinical decision rather than an
   operating point.
4. Two-lead morphology and a beat-sequence model (bigeminy/trigeminy are timing patterns a
   per-beat classifier cannot represent).
5. Prospective reader study: does a flagged-minutes view change how fast a tech reaches the
   same PVC burden as a full Holter read?

## Deploy it yourself

The repository ships a single image that serves the UI and the inference service on one
public port: [`deploy/Dockerfile`](deploy/Dockerfile). [`DEPLOY.md`](DEPLOY.md) documents
the free, no-card path: GitHub Actions builds that image into
`ghcr.io/gaelopr/pvc-scout:latest` (with Git LFS materialised), and Render free runs it
unchanged — no build, no card, one `*.onrender.com` URL. No credentials live in the
image, and the inference service is never published directly.

## Repository layout

```
src/ecgpipe.py        filters, QRS detector, beat features, annotation matching
src/download_data.py  PhysioNet download (~73 MB), cached
src/run_pipeline.py   builds beat datasets for all 48 records (detected + oracle peaks)
src/train_eval.py     splits, models, baselines, bootstrap CIs, figures, metrics.json
src/app.py            Streamlit demo: held-out records + uploaded CSV, live inference
src/predict.py        CLI scorer for one record or one CSV file
src/check_readme_metrics.py  re-fits the models from artifacts/ and checks every README number
api/                  FastAPI service behind the web app (no model code of its own)
api/reliability.py    morphology-shift and rhythm gates, upload quality, burden interval, per-beat reasons
src/calibrate.py      Brier / ECE / reliability curve on the held-out records; writes calibration.json
tools/                bench_deployment.py measures the deployed service; audit_gate.py audits the
                      morphology-shift gate on all 48 records with a threshold sweep;
                      audit_gate_nsrdb.py measures the gate's false-alarm rate on 72 windows of
                      normal sinus rhythm
web/                  Next.js + TypeScript + Tailwind interface, Supabase history
docs/                 public project site published on GitHub Pages (static, no build)
assets/               logo (vector + PNG) and dated app screenshots
reports/              metrics.json, per-record CSVs, figures (regenerated by train_eval)
requirements-lock.txt full dependency closure (direct + transitive) at exact versions
.github/workflows/    CI (pytest + build) and the Pages deployment
```

## Attribution

* **Model card:** [`MODEL_CARD.md`](MODEL_CARD.md) — one page for a reviewer: intended use, data,
  metrics, failure modes, what it must not be used for. Citation metadata in [`CITATION.cff`](CITATION.cff).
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
  pandas, Matplotlib, Streamlit, joblib. The inference service adds FastAPI and uvicorn;
  the web interface adds Next.js 16, React 19, Tailwind CSS 4, `@supabase/supabase-js`
  (optional run history) and Playwright (end-to-end tests).
* **AI disclosure:** written with **Freebuff** (the Codebuff coding agent, running an
  OpenAI/Anthropic-class model). It drafted the modules, the evaluation harness, this README,
  `SUBMISSION.md` and the demo voiceover script from the author's specification. The author
  chose the task, the protocol, the baselines and the thresholds, ran the pipeline, and
  reviewed the outputs. No number in this README is quoted from a model output — all come
  from `reports/metrics.json`, produced by `src/train_eval.py`.

## Licence

Code MIT (see [`LICENSE`](LICENSE)). Derived data and figures follow the MIT-BIH ODC-BY 1.0
attribution requirement. The database files under `data/mitdb/` are redistributed
unmodified under ODC-BY 1.0 with the attribution above (stored with Git LFS);
`src/download_data.py` can also fetch them from PhysioNet under its own terms.
