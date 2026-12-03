# Model card — PVC Scout

*One page for a reviewer who needs to know what this model is, what it was measured on, and
where it must not be used. Every number comes from `reports/metrics.json` and
`reports/calibration.json`, produced by `src/train_eval.py` and `src/calibrate.py`.*

## What it is

| | |
|---|---|
| Task | Beat-level detection of ventricular ectopic beats and an estimate of PVC burden (the share of beats that are ventricular) |
| Input | One ECG lead, 50–2000 Hz, mV or µV; resampled to 360 Hz. A MIT-BIH record id also works in the demo |
| Output | A per-beat score, a binary call at a fixed threshold, PVC burden in percent, the beats and minutes behind it |
| Model | `HistGradientBoostingClassifier` (scikit-learn) over 20 timing and morphology features |
| Threshold | 0.0152, tuned once on five DS1 validation records and then frozen |
| Runtime | CPU only, no GPU and no network at inference; ~4 s for a 30-minute record on one core |
| Version | `artifacts/model.joblib` at the commit that published this card; rebuild with `python src/train_eval.py` |

## Intended use

- **Research and triage.** Sorting or prioritising single-lead recordings by an estimated PVC
  burden, and pointing a reviewer at the minutes and beats that produced the estimate.
- **A screening input.** The number is an estimate to be checked against the signal and, where
  available, a full Holter read.

## Not for use

- **Not a diagnostic device.** No regulatory clearance of any kind. It must never be used to
  start, stop or change treatment.
- **Not a Holter replacement.** One lead, 30 minutes, one database.
- **Not for paced rhythms or paced patients.** See the failure analysis; the runtime reliability
  gate withholds a burden when it can demonstrate the measurement does not hold, but the gate
  is a check, not a diagnosis.
- **Not on leads it was not measured on.** The model saw MLII (falling back to channel 0 in the
  four records without it). V1, patch leads and consumer devices are outside the evaluation.

## Training and evaluation data

MIT-BIH Arrhythmia Database v1.0.0 (PhysioNet, ODC-BY 1.0): 48 half-hour recordings, 47
subjects, 360 Hz, beat annotations by two cardiologists with adjudication.

| Split | Records | Beats | PVCs |
|---|---|---|---|
| Train | 17 DS1 records | 39,921 | — |
| Validation (threshold only) | 106, 112, 116, 124, 201 | 10,469 | — |
| Test (scored once) | 22 DS2 records | 49,225 | 3,182 (6.46 %) |

Inter-patient split of de Chazal et al. (2004). Paced records 102/104/107/217 are excluded as in
the AAMI convention. Fusion beats (`F`) are excluded from training and scoring. Record 202 shares
a subject with training record 201; removing it leaves sensitivity 0.991 / PPV 0.791.

## Measured performance (held-out DS2, 22 unseen patients)

| Model | Sensitivity | PPV | F1 | Burden MAE |
|---|---|---|---|---|
| **gbdt_all** (shipped) | **0.991** | 0.788 | **0.878** | 1.83 pp |
| logreg_all | 0.981 | 0.795 | 0.878 | 1.45 pp |

95 % intervals for the shipped model (2,000 bootstrap resamples **over records**): sensitivity
0.982–0.996, PPV 0.515–0.917, F1 0.678–0.953, burden MAE 0.70–3.43 pp. The PPV interval is wide
because per-record PPV ranges from 0 to 1.

QRS detection (our own implementation): sensitivity 0.9966 / PPV 0.9856 against the cardiologist
marks over 48 records and 108,658 beats.

Calibration, measured on the held-out records: Brier 0.0041 against 0.0605 for a
constant-prevalence predictor; expected calibration error 0.25 pp. An isotonic map fitted on the
five validation records made it worse (ECE 1.76 pp), and per-record calibration is not
established. The score is not a probability of a patient-level event.

## Failure modes

| Failure | Evidence | Status |
|---|---|---|
| A record whose beat morphology changes mid-recording | Record 117: 0 % reference burden, ungated model 15 %, almost all of it from minutes 0–11 where the beats differ from the record's median beat. | The runtime gate detects the shift and withholds the burden. |
| Paced / ventricular wide-complex rhythms | 50 %+ wide beats at a near-constant rate. | Reported as a suspicion, not withheld; the model under-represents paced beats. |
| Artefact, clipping, flatline | Upload quality checks. | A hard failure refuses to score before inference. |
| Detector misses | 0.34 % of beats, concentrated in artefact and pacing. | Misses propagate into the burden denominator. |
| Small numbers of false positives on zero-PVC records | Seven DS2 records with 0 PVCs still show a non-zero burden. | Documented; a zero is not evidence of a zero. |

## Reliability gate: provenance and audit

The runtime gate that withholds a burden is a heuristic, and its thresholds were chosen from
record 117: template correlation below 0.70, a low-correlation run of at least 3 minutes covering
at least 15 % of the beats, and at least 8 pp more predicted burden inside that run than outside.
That is selection on a single case, so it is audited rather than asserted.

`tools/audit_gate.py` runs the full pipeline on **all 48 MIT-BIH records** (`reports/gate_audit.json`).
At the shipped thresholds the gate withholds **4 of 48**:

| Record | Why it fires | Legitimate to withhold? |
|---|---|---|
| 117 | Beat shape changes mid-record; 0 % reference vs 15 % predicted | Yes — the target case |
| 102 | 92 % paced beats | Yes, though for the wrong reason (it is a paced record, not a morphology shift) |
| 217 | 68 % paced beats | Yes, same caveat |
| 207 | Conduction alternates LBBB/RBBB, multiform PVCs, idioventricular rhythm; detector PPV 0.831 | Defensible, and the model's reading there is already unreliable |

It is **not** a pacing detector: records 104 and 107 are paced and pass the gate because their
morphology is stable enough. A paced recording can therefore still return a burden.

The thresholds are not knife-edge: across an 81-combination grid (correlation 0.60–0.90, run
length 2–5 minutes, beat share 10–25 %, disparity 5–20 pp) the number of withheld records is
always between 1 and 4, and 36 of the 81 combinations withhold the same four. The binding
conditions are run length and beat share; correlation and disparity can move a lot without
changing the outcome.

`reports/gate_audit.json` carries the per-record evidence, including the closest non-blocked
cases. Record 108, for instance, has a 7-minute low-correlation stretch covering 20 % of its
beats, and is deliberately not withheld because the model reads *less* burden there.

**False alarms on normal rhythm.** `tools/audit_gate_nsrdb.py` runs the same pipeline and
`reliability.assess` on the MIT-BIH Normal Sinus Rhythm Database (18 subjects, ~24 h Holters, no
arrhythmia annotations): four 30-minute windows per subject, at 0, 6, 12 and 18 hours, for 72
windows of normal sinus rhythm (`reports/gate_nsrdb.json`). The gate withholds **1 of 72**
(1.39 %, exact 95 % CI 0.04–7.50 %), and that window is an artifact stretch — record 16272 at 6 h,
which the NSRDB expert annotations mark as 59.2 % noisy on ECG1 with 1023 isolated QRS-like
artifacts, has a 9.25 mV peak-to-peak swing against a 2.56 mV median across the set, local RR
variability 0.99, and a 19-minute run at template correlation 0.04 where the model reads 72.0 %
burden. None
of the 71 readable windows were withheld (95 % upper bound 5.06 %), and the predicted burden on
those stays at a median 0.05 % and at most 5.76 %. This measures false alarms only: NSRDB has no
PVC annotations, so it says nothing about missed beats.

**Limits.** The audit covers the same 48 records that include record 117, so it is in-sample with
respect to the threshold choice. It shows the rule does not over-fire across the database; it
does not establish that the cut-offs transfer to another dataset, lead or population. The gate is
a safety aid, not a validated decision rule.

## Ethical and deployment notes

- False negatives hide a high burden in the patient who most needs follow-up; false positives
  create anxiety, extra visits and, in the wrong hands, unnecessary antiarrhythmic therapy.
- Every output is a research estimate and must be reviewed by a clinician.
- MIT-BIH is 47 patients recorded 1975–1979, enriched for hard arrhythmias: a test bed, not a
  population sample. No demographic subgroup analysis has been done.
- No prospective deployment, no external cohort, no reader study.

## Attribution

Moody GB, Mark RG (2001), *The impact of the MIT-BIH Arrhythmia Database*, IEEE Eng Med Biol
20(3):45–50; PhysioNet, ODC-BY 1.0. Pan J, Tompkins WJ (1985), *A real-time QRS detection
algorithm*, IEEE TBME 32(3). de Chazal P, O'Dwyer M, Reilly RB (2004), *Automatic classification
of heartbeats using ECG morphology and heartbeat interval features*, IEEE TBME 51(7).

Code MIT. Data and derived figures under the ODC-BY 1.0 attribution requirement.
