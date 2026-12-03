# Demo video script

A narrated screen recording of the running app, **2:20**. It is built around the three things
that are actually verified: the gate that refuses record 117, the audit of all 48 records, and
the 95 % interval on a reported burden.

Every number spoken below appears on screen or in `README.md` / `MODEL_CARD.md` in the same form.
If a screen does not show a number, the narration does not claim it. Timings assume 150 words per
minute with a two-second beat between scenes.

---

## Before you record

1. **Warm the service.** The free deployment sleeps: open
   `https://pvc-scout-tech.onrender.com/analyse?record=200` two minutes before recording and wait
   for the first result (measured: 67 s cold, then ~23 s per 30-minute record). Do not record a spinner.
2. **Open the tabs in order**, so the cuts are fast: `/` · `/analyse?record=200` ·
   `/analyse?record=117` · the `README.md` gate-audit table. Run 200 and 117 once so the results
   are cached, then reload.
3. Viewport 1280×800, browser at 100 %, bookmarks bar hidden, one window, notifications off.
4. Record at 1080p30. Burn captions from the narration text if the platform allows it.
5. **Do not edit numbers.** If a screen shows a different value, the deployment is older than
   the script — fix the deployment, not the line.

## Scene list

| # | Time | Screen | Purpose |
|---|---|---|---|
| 1 | 0:00–0:14 | `/analyse?record=200`, results in place | The claim, in one line |
| 2 | 0:14–0:32 | `/` overview | Scored on unseen patients, same pipeline |
| 3 | 0:32–0:55 | record 200: gauge, interval, flagged table | The number with its uncertainty |
| 4 | 0:55–1:31 | record 117: refusal banner | The gate, with the evidence for refusing |
| 5 | 1:31–1:58 | `README.md` gate-audit table | The gate is audited, not asserted |
| 6 | 1:58–2:15 | record 200: `Report` export | Calibration, limits, deliverable |
| 7 | 2:15–2:21 | End card | Where it lives, what it is not |

---

## 1 · Cold open — 0:00–0:14

**Screen.** Record 200 already analysed. Slow push-in on the burden gauge and the line under it.

**Narration.**
> One ECG lead in. A ventricular ectopic burden out — with the evidence behind the number, and
> with the recordings where the model should not be trusted to give one.

**Caption.** `PVC Scout — research prototype, not a diagnosis.`

## 2 · What it is — 0:14–0:32

**Screen.** Overview: headline metrics, the reading queue.

**Narration.**
> PVC Scout measures how much of a rhythm is ventricular ectopic beats. Scored on twenty-two
> patients it never saw: sensitivity 0.991, PPV 0.788. Everything here comes from the same Python
> pipeline as that table — nothing re-implemented in JavaScript.

**Action.** Hover the held-out row; do not open a record yet.

## 3 · A reported number — 0:32–0:55

**Screen.** `/analyse?record=200`. Gauge, then the line under it, then scroll to the flagged table.

**Narration.**
> A held-out patient: thirty-one point nine percent of beats are ventricular, and the 95 %
> interval is 27.4 to 36.0. That interval resamples minutes, not beats — a run of bigeminy is
> not forty independent events. Below, every flagged beat and the features behind it.

**Action.** Hover one row in `What is unusual` so its z-scores are readable.

## 4 · The refusal — 0:55–1:31

**Screen.** `/analyse?record=117`. Hold two seconds on the banner before speaking.

**Narration.**
> This patient is why the next part exists. The model predicts fifteen percent burden; the
> reference is zero. From minute four to eleven the beat shape changes — template correlation
> 0.34, against 0.98 elsewhere — and the model reads 38 percent there, 8 percent in the rest.
> Same classifier input, different morphology, so the app refuses the number: Not scored,
> reliability gate failed. The strip, the timeline and the beats stay, because the useful output
> is the refusal and its evidence.

**Action.** Scroll from the banner to the evidence: the minute span, both correlations, the two
burden readings. Then the per-minute chart showing the change.

**Do not say** that 117 is a pacemaker. It is not: its 1,534 annotations are all normal beats, and
the failure is a mid-record morphology change.

## 5 · The audit — 1:31–1:58

**Screen.** The `Gate audit` table in `README.md`, scrolled to the threshold rows.

**Narration.**
> That gate is audited, not asserted. Its thresholds came from this one record, so we ran the
> pipeline over all forty-eight: it withholds four — two paced rhythms, one conduction-change
> record, and the target. It misses two other paced records: it is a morphology check, not a
> pacing detector. Across eighty-one threshold combinations it withholds between one and four,
> never more.

**Action.** Trace the `shipped rule` row, then the `correlation` row, which does not move it.

## 6 · Calibration, limits, deliverable — 1:58–2:15

**Screen.** Record 200, click the `Report` button. Show the Markdown at the interval row and the
gates section.

**Narration.**
> Scores are calibrated on held-out data — Brier 0.0041 against 0.0605 for a constant predictor
> — so thirty percent means about thirty percent. Every run exports this report, gates and
> interval included. Limits: one lead, one database, no diagnosis.

## 7 · End card — 2:15–2:21

**Screen.** Logo, then the URLs.

**Narration.**
> PVC Scout. Research prototype. Code, model card and the audit are in the repository.

**Text on card.**
```
PVC Scout — ventricular ectopic burden from one lead
github.com/gaelopr/pvc-scout  ·  gaelopr.github.io/pvc-scout
Research prototype. Estimates for review, not a diagnosis.
```

---

## Numbers that must match on screen

| Spoken | Where it is visible | Source of truth |
|---|---|---|
| 31.9 %, interval 27.4–36.0 | Record 200 gauge and the line under it | `reports/per_record_test.csv`, bootstrap in `api/reliability.py` |
| 15.1 % predicted, 0 % reference (117) | Refusal banner evidence | `reports/per_record_test.csv`, ungated row |
| correlation 0.34 vs 0.98; 38.3 % vs 8.1 % | Refusal banner | `reports/gate_audit.json` |
| 4 of 48: 102 · 117 · 207 · 217 | Gate-audit table | `reports/gate_audit.json` |
| 81 combinations, 1–4 records | Gate-audit prose | same file, `sensitivity` |
| sensitivity 0.991, PPV 0.788 | Overview headline | `reports/metrics.json`, guarded by CI |
| Brier 0.0041 vs 0.0605 | Calibration section | `reports/calibration.json` |

## Lines to avoid

- "Detects arrhythmias", "diagnoses", "clinically validated" — it estimates PVC burden on one lead.
- "The gate is validated." It is audited on the same 48 records, including the one that chose it.
- "Record 117 is paced." False; the failure is a morphology change.
- Any percentage not on screen. Read the interface, do not recall it.

## If something is off during recording

- **Service asleep or slow:** cut to the overview while it wakes, never a spinner longer than two seconds.
- **117 shows a burden instead of the banner:** the deployment is older than the gate. Stop,
  redeploy, re-record section 4 — do not narrate the banner over a gauge.
- **A number differs from this table:** the script is a claim about the deployed app. Keep the
  screen, fix the text afterwards, and do not read the old figure.
