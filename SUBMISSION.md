# Submission text — PVC Scout

*Copy-paste source for the Devpost form. Every number here comes from
`reports/metrics.json`, produced by `src/train_eval.py`.*

**Track(s):** Grand Prize · Excellence in Research & Reproducibility · Most Promising Venture · Best Logo · Best User Interface · Best Presentation

## Inspiration / problem and who has it

PVC burden — the share of heartbeats that are ventricular ectopic — is a routine input to
arrhythmia risk after a heart attack and to the work-up for PVC-induced cardiomyopathy.
It is usually obtained from a 24-hour Holter: ~100,000 beats that a human has to look at.
The bottleneck is attention. A reading service has a backlog, a small clinic has a
single-lead device and no reader, and a patient's burden is often never quantified at all.
This project estimates that number from one lead, on a CPU, in ~4 seconds per half-hour
recording.

## What it does

Loads a single-lead ECG, detects QRS complexes, describes each beat with 20 timing and
morphology features, and classifies ventricular ectopic beats with gradient boosting. It
reports PVC burden (%) and lists the beats that drove the estimate, so a reviewer sees
*why* the number is what it is.

## What it refuses to report

A classifier always returns a number, so the interface decides when not to show one. Three
checks run on every analysis: a **morphology shift** (a contiguous stretch whose beat shape
differs from the record's median beat while the model reads a much higher burden there), a
**wide-and-regular** suspicion of a paced or ventricular rhythm, and, for uploads, **signal
quality** (flatline, saturation, hum, amplitude, rate) which refuses to score before inference.
Each analysis carries a **95 % burden interval** bootstrapped over minutes, and each flagged beat
lists what is unusual about it against its own record. When a gate blocks, the burden is withheld
and the strip, the timeline and the flagged beats stay on screen.

The gate was audited on all 48 records, not just the 22 scored ones: it withholds **4 of 48**, and
the audit says what the extra three are (two paced rhythms and the database's own "extremely
difficult" conduction-change record), which ones it misses (two other paced records), and that it
is flat across a wide threshold grid. The thresholds were chosen from record 117, and the audit is
in-sample with respect to that choice — `MODEL_CARD.md` states this limit explicitly.

## Method

1. 60 Hz notch + 0.5–40 Hz zero-phase band-pass (SciPy SOS filtering).
2. Pan–Tompkins-style QRS detector written for this project: 5–15 Hz band, derivative,
   squaring, 150 ms integration, adaptive SPKI/NPKI thresholds, search-back, refractory
   period, refinement to the local extremum.
3. Per-beat features: RR timing (prematurity ratio, compensatory-pause ratio, local RR
   variability, rate) and morphology (QRS width from a smoothed derivative envelope,
   amplitudes, slopes, area, 5–15 Hz / 0.5–5 Hz energy ratio, skewness, kurtosis, zero
   crossings, correlation with the patient's own median beat).
4. `HistGradientBoostingClassifier` (scikit-learn, balanced class weights), decision
   threshold tuned once on 5 validation records.

## Evaluation

**Data.** MIT-BIH Arrhythmia Database (PhysioNet, ODC-BY): 48 records / 47 subjects, beat
annotations by two cardiologists. 108,658 annotated beats, 7,236 ventricular ectopic.

**Protocol.** de Chazal DS1/DS2 inter-patient split: 17 train records, 5 validation records
(seed 20261201), **22 held-out DS2 records scored once**. Paced records 102/104/107/217
excluded as in the AAMI convention. Test: 49,225 beats, 3,182 PVCs (6.46% prevalence).

**Metric.** Beat-level sensitivity / PPV / F1 for the ventricular-ectopic class on held-out
patients, and per-record PVC-burden MAE in percentage points. 95% CIs from 2,000 bootstrap
resamples over records.

**Results.**

| Model | Sensitivity | PPV | F1 | Burden MAE |
|---|---|---|---|---|
| Gradient boosting, all features | 0.991 | 0.788 | 0.878 | 1.83 pp |
| Logistic regression, all features | 0.981 | 0.795 | 0.878 | 1.45 pp |
| Ablation: no per-patient template | 0.989 | 0.598 | 0.746 | 4.19 pp |
| Clinical rule: RR prematurity | 0.895 | 0.526 | 0.663 | 5.06 pp |
| Clinical rule: QRS width ≥ ~89 ms | 0.546 | 0.164 | 0.253 | 17.22 pp |

CIs (gradient boosting): sensitivity 0.982–0.996, PPV 0.515–0.917, F1 0.678–0.953, burden
MAE 0.70–3.43 pp.

**Cost.** CPU only, ~4.0 s per 30-minute record (mean over 48 records, 2.7–5.7 s).
No GPU, no network at inference.

**What the comparison means.** QRS width alone is a poor PVC detector; timing alone is
better but far from sufficient; morphology adds 0.30 F1 over the timing-only logistic
regression (0.576 → 0.878), and the
per-patient template features add 0.13 F1 over the same model without them. A logistic
regression matches gradient boosting, so the gain is in the features, not the model class.

**Error decomposition.** On annotated R peaks instead of detected peaks, PPV rises 0.788 →
0.857 at unchanged sensitivity: about a third of false positives are detector errors.
Our detector itself scores Se 0.9966 / PPV 0.9856 against the cardiologist marks across all
48 records and 108,658 beats.

**Leakage check.** Record 202 shares its subject with training record 201; removing 202
from the test set leaves sensitivity 0.991 / PPV 0.791.

## Who benefits, and who could be harmed

*Benefits:* Holter reading services could triage by predicted burden and review flagged
minutes instead of whole recordings; clinics with single-lead devices and no cardiologist
get a quantified burden.

*Harms:* false negatives hide a high burden; false positives cause anxiety, extra visits
and possibly unnecessary antiarrhythmic therapy. The dangerous failure mode is quantified
below. Output is a research estimate, requires clinician review, and must never be used to
start, stop or change treatment. Not a diagnostic device; no regulatory clearance.

## Limitations (and where this stops being useful)

* **A change of beat morphology mid-record breaks it.** Record 117 (0.0% reference PVC burden)
  is predicted at **15.1%**, almost all of it from minutes 0–11 where the beats differ from the
  record's median beat (template correlation 0.31 against 0.98 elsewhere). The runtime gate
  detects that shift and withholds the burden; the stored 15.1% stays in the per-record table as
  the ungated evidence. Record 222 (0.0%) is predicted at 4.1%, record 105 (1.6%) at 9.3%.
  Paced rhythms, which this model barely saw in training, are only reported as a suspicion —
  a paced recording is a case for a human.
* **Single lead, one database.** MLII only (V1 carries bundle-branch information). MIT-BIH
  is 47 patients recorded 1975–1979, enriched for hard arrhythmias: a test bed, not a
  population sample. Four records lack MLII and fall back to channel 0.
* **Fusion beats (`F`)** are excluded rather than modelled; they are the least reproducible
  label in the database.
* **Calibration was measured, and the old caveat was too pessimistic.** On the held-out records
  the scores track observed frequency (Brier 0.0041 vs 0.0605 for a constant-prevalence
  predictor, ECE 0.25 pp; `reports/calibration.json`, `src/calibrate.py`). Fitting isotonic
  regression on the five validation records made it worse (ECE 1.76 pp), so it is not shipped.
  The 0.015 threshold is still an operating point chosen for sensitivity, not a clinical
  probability, and per-record calibration is not established.
* **No external validation** on PTB-XL/CPSC, no prospective deployment, no subgroup analysis.
* **Burden is conditional on beat detection** (denominator: labelled detected beats), which
  slightly flatters burden accuracy.
* Detector misses 0.34% of beats, concentrated in artifact/paced records.

## What I would do with another month

1. External validation on PTB-XL and CPSC-2021, including age/sex subgroups.
2. A paced-beat class plus a "refuse to score" path (the 117 failure is an architecture
   problem, not a tuning problem).
3. Per-site calibration with enough beats to fit it — the five-record attempt is implemented in
   `src/calibrate.py` and made the scores worse, which is itself a result worth keeping.
4. Two-lead morphology and a beat-sequence model, so bigeminy/trigeminy patterns are
   representable.
5. A reader study: does a flagged-minutes view get a tech to the reference burden faster
   than a full Holter read?

## Model card and citation

[`MODEL_CARD.md`](MODEL_CARD.md) is the one-page version for a reviewer: intended use, data,
metrics, failure modes and what the model must not be used for. [`CITATION.cff`](CITATION.cff)
makes the repository citable (a Zenodo DOI can be minted from the same metadata at release).

## Attribution

MIT-BIH Arrhythmia Database v1.0.0, Moody & Mark 2001, PhysioNet, ODC-BY 1.0 (data and
cardiologist reference labels). Pan & Tompkins 1985 (QRS detection algorithm,
re-implemented). de Chazal et al. 2004 (inter-patient DS1/DS2 split). NumPy, SciPy,
scikit-learn, wfdb, pandas, Matplotlib, Streamlit, joblib; FastAPI and uvicorn (inference
service); Next.js 16, React 19, Tailwind CSS 4, `@supabase/supabase-js` (optional history)
and Playwright (end-to-end tests) for the web app. **AI tools:** written with Freebuff
(the Codebuff coding agent), which drafted the code, the evaluation harness, the README, this
description and the demo voiceover script from the author's specification; the author chose the
task, protocol, baselines and thresholds, ran the pipeline, and reviewed the outputs. All
numbers are produced by the repository's scripts, not by the model.

## Path to adoption (Most Promising Venture)

**Who would pay.** Holter and telemetry reading services, which bill per recording read and
carry a backlog; and vendors shipping single-lead wearables or patch monitors, who need a
burden number for a clinician rather than a raw strip.

**Why the economics work.** Inference is ~4 s of one CPU core per half-hour record, with no GPU
and no network, on the workstation a reading service already has. The saving is reader
attention: triage by predicted burden, review flagged minutes instead of 100,000 beats.

**What adoption would require, in order.** A pacing/artifact gate that refuses to score (the
117 failure is disqualifying for clinical use as it stands), probability calibration per site,
external validation on a second cohort, per-site calibration with an adequate set, and a reader
study showing a tech reaches the same burden from flagged minutes faster than from a full read.
The reliability gate (morphology shift, wide-and-regular, upload quality) is the first item of
that list already shipped: it withholds the documented failure instead of reporting 15%.

**Evidence of demand: none yet.** No interviews, no pilot, no letters of intent. What exists is
a quantified bottleneck (backlogged reads, clinics with no reader) and a working, evaluated
pipeline. The honest status is a promising prototype, not a validated product.

## Logo

`assets/logo.png` (1254 px master, also the thumbnail and the OG image), with the mark cropped
to `web/public/logo-mark.png` for the favicon and the app sidebar. A dark square holding a
magnifying glass whose lens is a single ECG trace: the cobalt ring and the cyan trace carry the
signal, a field of small pixel squares carries the data side, and the white handle grounds it.
The wordmark sets `PVC-SCOUT` in a wide geometric face and turns the `O` into a target
crosshair, with the line *AI for cardiac insight* beneath it. The mark reads as the two halves
of the project — a heartbeat and a model looking at it — and stays legible at 26 px. Original
artwork, no icon set, no stock art.

Used across the app (favicon and header) and on the public project site:
<https://gaelopr.github.io/pvc-scout/>.

## Demo video

An 84 s silent screen recording of the running app (overview → held-out record 200 → the paced-rhythm
failure case, record 117 → Evaluation → Method & limitations):

- Video: https://github.com/gaelopr/pvc-scout/releases/download/demo-v1/pvc-scout-demo.mp4
- Release page: https://github.com/gaelopr/pvc-scout/releases/tag/demo-v1

Screenshots of the same screens are in `assets/screenshots/` and shown in the README.

The narration script for the current cut — the gate on record 117, the 48-record audit and the
95 % interval — is [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md), with every spoken number tied to the file
that produces it.

## Running it

```bash
pip install -r requirements.txt
python src/download_data.py      # ~100 MB, cached
python src/run_pipeline.py       # ~6 min
python src/train_eval.py         # ~2 min, writes reports/
streamlit run src/app.py         # demo
```
