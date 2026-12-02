# Voiceover — PVC Scout demo (84 s, 1280×720, silent)

Cue times were read off the rendered video, not guessed: title card to ~0:03, record 200 from 0:04 to
0:40, the switch to record 117 at ~0:41, the Evaluation tab at ~0:53, Method & limitations at ~1:20,
picture ends at 1:24. The recording was generated from the running app (Next.js on :3000 + FastAPI
on :8000) with Playwright at 1280×720 and re-encoded to H.264/AAC.

The read is **195 words**, about 81 seconds of speech inside 84 seconds of picture — the pauses are
the point, so don't fill them.

**The picture.** The 84 s silent recording is published as a GitHub release asset:
[`pvc-scout-demo.mp4`](https://github.com/gaelopr/pvc-scout/releases/download/demo-v1/pvc-scout-demo.mp4)
(release [`demo-v1`](https://github.com/gaelopr/pvc-scout/releases/tag/demo-v1)). A local copy lives
at `demo/pvc-scout-demo.mp4` (gitignored). Play it at 1× in one window with its audio muted, and say
each line as its cue arrives. One take; if you slip, restart that section rather than patching a word.
Leave half a second of silence at the top so the tracks can be aligned. Then:

```bash
ffmpeg -i demo/pvc-scout-demo.mp4 -i voice.wav -c:v copy -c:a aac -b:a 160k -shortest demo/pvc-scout-demo-voiced.mp4
```

---

### 0:00–0:11 · title card, sidebar
> This is PVC Scout. From one ECG lead it finds premature ventricular contractions and reports PVC
> burden — the share of beats that are ventricular.

*24 words.*

### 0:11–0:24 · record 200, the four metric cards
> On a held-out record: 2,596 beats in about four seconds, on a CPU. It estimates 31.9 per cent
> burden; the cardiologists scored 31.7. Sensitivity and PPV, both 0.99.

*28 words.*

### 0:24–0:31 · per-minute burden chart
> The chart breaks that out minute by minute, so a run of bigeminy shows up instead of being averaged
> away.

*20 words.*

### 0:31–0:41 · ECG strip
> The strip shows every decision: red agreed with the cardiologist, purple a missed PVC, orange a
> false alarm. Unlabelled beats are excluded — this is classification error, not peak picking.

*29 words.*

### 0:41–0:53 · record 117, the failure case
> Record 117 is where it breaks. Fully paced rhythm, reference burden zero — it says 15.1 per cent.
> Paced beats look ventricular, and nothing here refuses to score.

*27 words.*

### 0:53–1:09 · Evaluation tab: model table, then both figures
> On 22 held-out patients — 49,225 beats, nobody seen in training — gradient boosting gets 0.99
> sensitivity, 0.79 PPV, F1 0.88, and burden error of 1.83 points. Logistic regression buys a better
> burden estimate, 1.45.

*33 words.*

### 1:09–1:20 · burden scatter, then the failure table
> The scatter shows what the average hides: the paced records carry most of the error. Every number,
> split and baseline is in the repo.

*24 words.*

### 1:20–1:24 · Method tab
> Research prototype, reviewed by a clinician — not a medical device.

*10 words.*

---

## One-block read-through

This is PVC Scout. From one ECG lead it finds premature ventricular contractions and reports PVC
burden — the share of beats that are ventricular. On a held-out record: 2,596 beats in about four
seconds, on a CPU. It estimates 31.9 per cent burden; the cardiologists scored 31.7. Sensitivity and
PPV, both 0.99. The chart breaks that out minute by minute, so a run of bigeminy shows up instead of
being averaged away. The strip shows every decision: red agreed with the cardiologist, purple a missed
PVC, orange a false alarm. Unlabelled beats are excluded — this is classification error, not peak
picking. Record 117 is where it breaks. Fully paced rhythm, reference burden zero — it says 15.1 per
cent. Paced beats look ventricular, and nothing here refuses to score. On 22 held-out patients —
49,225 beats, nobody seen in training — gradient boosting gets 0.99 sensitivity, 0.79 PPV, F1 0.88,
and burden error of 1.83 points. Logistic regression buys a better burden estimate, 1.45. The scatter
shows what the average hides: the paced records carry most of the error. Every number, split and
baseline is in the repo. Research prototype, reviewed by a clinician — not a medical device.

## If you overrun

The least costly cuts, in order: "not peak picking" (0:31), "instead of being averaged away" (0:24),
then "on a CPU" (0:11). Do not cut the failure case or the disclaimer — those are what makes the
submission credible.
