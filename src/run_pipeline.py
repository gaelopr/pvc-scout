"""Build beat-level datasets for all 48 MIT-BIH records.

Two datasets are produced from the same code path:

  artifacts/beats_detected.npz   peaks from our own QRS detector (end-to-end)
  artifacts/beats_reference.npz  annotated R peaks (peak-oracle, classifier only)

Run:
    python src/run_pipeline.py
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from ecgpipe import FEATURE_NAMES, process_record

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "artifacts"
REP = ROOT / "reports"

RECORDS = [
    "100", "101", "102", "103", "104", "105", "106", "107", "108", "109",
    "111", "112", "113", "114", "115", "116", "117", "118", "119", "121",
    "122", "123", "124", "200", "201", "202", "203", "205", "207", "208",
    "209", "210", "212", "213", "214", "215", "217", "219", "220", "221",
    "222", "223", "228", "230", "231", "232", "233", "234",
]


def build(mode: str) -> dict:
    X, y, recs, syms, beat_idx = [], [], [], [], []
    det_rows = []
    for i, rec in enumerate(RECORDS):
        t0 = time.time()
        b = process_record(rec, peaks=mode)
        keep = b.labels >= 0
        X.append(b.features[keep])
        y.append(b.labels[keep])
        recs.extend([rec] * int(keep.sum()))
        syms.extend([s for s, k in zip(b.symbols, keep) if k])
        beat_idx.append(np.flatnonzero(keep))
        se = b.det_tp / max(b.det_tp + b.det_fn, 1)
        ppv = b.det_tp / max(b.det_tp + b.det_fp, 1)
        det_rows.append({
            "record": rec, "n_reference": b.det_tp + b.det_fn, "n_detected": b.det_tp + b.det_fp,
            "matched": b.det_tp, "false_positives": b.det_fp, "missed": b.det_fn,
            "se": se, "ppv": ppv,
            "n_pvc": int((b.labels == 1).sum()),
            "pvc_burden_ref_pct": 100.0 * float((b.labels == 1).sum()) / max(int((b.labels >= 0).sum()), 1),
            "runtime_s": round(time.time() - t0, 2),
        })
        print(f"[{i+1:2d}/{len(RECORDS)}] {rec}: beats={int(keep.sum())} pvc={int((b.labels == 1).sum())} "
              f"Se={se:.4f} PPV={ppv:.4f} ({time.time()-t0:.1f}s)")

    ds = {
        "X": np.concatenate(X),
        "y": np.concatenate(y).astype(np.int8),
        "record": np.array(recs),
        "symbol": np.array(syms),
        "features": np.array(FEATURE_NAMES),
        "mode": mode,
    }
    ART.mkdir(exist_ok=True)
    np.savez_compressed(ART / f"beats_{mode}.npz", **ds)
    det = pd.DataFrame(det_rows)
    det.to_csv(REP / f"detection_{mode}.csv", index=False)
    return {"mode": mode, "n_beats": int(len(ds["y"])), "n_pvc": int(ds["y"].sum()),
            "pooled_se": float(det["matched"].sum() / max(det["n_reference"].sum(), 1)),
            "pooled_ppv": float(det["matched"].sum() / max(det["n_detected"].sum(), 1))}


def main():
    REP.mkdir(exist_ok=True)
    summary = {}
    for mode in ("detected", "reference"):
        print(f"\n=== {mode} peaks ===")
        summary[mode] = build(mode)
        print(json.dumps(summary[mode], indent=2))
    (REP / "pipeline_summary.json").write_text(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
