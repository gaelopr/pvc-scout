"""Command-line scoring for a single ECG, outside the browser.

Examples
--------
    python src/predict.py --record 208
    python src/predict.py --record 117 --threshold 0.05
    python src/predict.py --csv my_ecg.csv --fs 250 --units uV --out beats.csv

Prints PVC burden and, for MIT-BIH records, the record's detection quality against
the cardiologist annotations. Writes one row per detected beat with its score.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ecgpipe import FEATURE_NAMES, build_beat_set, load_ecg_csv, process_record

ROOT = Path(__file__).resolve().parent.parent
BUNDLE = ROOT / "artifacts" / "model.joblib"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--record", help="MIT-BIH record id, e.g. 208")
    src.add_argument("--csv", help="CSV/TXT file with one ECG column per line")
    ap.add_argument("--fs", type=float, default=360, help="sampling rate of --csv input (default 360)")
    ap.add_argument("--units", choices=["mV", "uV"], default="mV")
    ap.add_argument("--threshold", type=float, default=None,
                    help="override the validation-tuned decision threshold")
    ap.add_argument("--out", default=None, help="write per-beat scores here (CSV)")
    args = ap.parse_args()

    if not BUNDLE.exists():
        raise SystemExit("artifacts/model.joblib not found. Run python src/train_eval.py first.")
    bundle = joblib.load(BUNDLE)

    if args.record:
        beats = process_record(args.record, peaks="detected")
        name = f"record {args.record}"
    else:
        x, fs = load_ecg_csv(args.csv, args.fs, units=args.units)
        beats = build_beat_set(x, fs, rec_id=Path(args.csv).stem, lead="csv")
        name = args.csv

    prob = bundle["model"].predict_proba(np.asarray(beats.features, float))[:, 1]
    thr = float(args.threshold if args.threshold is not None else bundle["threshold"])
    pred = prob >= thr
    labelled = beats.labels >= 0

    summary = {
        "source": name,
        "sampling_rate_hz": beats.fs,
        "duration_min": round(beats.duration_s / 60.0, 2),
        "beats_detected": int(len(beats.r_peaks)),
        "threshold": round(thr, 4),
        "pvc_beats_flagged": int(pred[labelled].sum() if labelled.any() else pred.sum()),
        "pvc_burden_predicted_pct": round(100.0 * float(pred[labelled].mean() if labelled.any() else pred.mean()), 2),
    }
    if beats.has_reference:
        y = beats.labels[labelled] == 1
        p = pred[labelled]
        tp, fp, fn = int((y & p).sum()), int((~y & p).sum()), int((y & ~p).sum())
        summary.update({
            "pvc_burden_reference_pct": round(100.0 * float(y.mean()), 2),
            "sensitivity": round(tp / (tp + fn), 4) if tp + fn else None,
            "ppv": round(tp / (tp + fp), 4) if tp + fp else None,
            "qrs_detection": {
                "sensitivity": round(beats.det_tp / max(beats.det_tp + beats.det_fn, 1), 4),
                "ppv": round(beats.det_tp / max(beats.det_tp + beats.det_fp, 1), 4),
            },
        })
    print(json.dumps(summary, indent=2))

    if args.out:
        rows = pd.DataFrame({
            "time_s": np.round(beats.r_peaks / beats.fs, 3),
            "p_ventricular": np.round(prob, 4),
            "flagged": pred,
            "reference_symbol": beats.symbols,
            "reference_ventricular": np.where(labelled, (beats.labels == 1).astype(int), -1),
        })
        feat = pd.DataFrame(beats.features, columns=FEATURE_NAMES)
        out = pd.concat([rows, feat.round(3)], axis=1)
        out.to_csv(args.out, index=False)
        print(f"wrote {len(out)} beat rows -> {args.out}")


if __name__ == "__main__":
    main()
