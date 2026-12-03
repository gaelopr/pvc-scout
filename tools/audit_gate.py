"""Audit the morphology-shift gate on every MIT-BIH record.

The gate's thresholds (template correlation 0.70, 3 minutes, 15 % of beats,
8 pp burden disparity) were chosen after looking at record 117, which is the
record the gate was built for. That is selection on one case, so this script
answers the question a reviewer should ask: on the full database, how many
records does the gate fire on, how close are the others to firing, and how much
does the answer move when the thresholds are nudged.

It runs the real pipeline (detector, features, classifier) on all 48 records,
because artifacts/beats_detected.npz stores no timestamps and the gate is
defined over minutes.

    python tools/audit_gate.py

Writes ``reports/gate_audit.json``. This audit is *not* independent validation:
it covers the same 48 records, including the 117 that chose the thresholds.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

from api import service  # noqa: E402
from api.reliability import (  # noqa: E402
    BLOCK_DISPARITY_PP,
    IDX,
    MIN_SHIFT_MINUTES,
    MIN_SHIFT_SHARE,
    TEMPLATE_LOW,
    template_shift,
)

OUT = ROOT / "reports" / "gate_audit.json"
DATA = ROOT / "data" / "mitdb"
EXCLUDED_PACED = {"102", "104", "107", "217"}  # AAMI-excluded, still real records


def records() -> list[str]:
    return sorted(path.stem for path in DATA.glob("*.hea"))


def main() -> None:
    bundle = service.bundle()
    model, threshold = bundle["model"], service.default_threshold()
    ids = records()
    print(f"{len(ids)} records, threshold {threshold:.5f}")
    print(f"shipped rule: corr<{TEMPLATE_LOW}, >= {MIN_SHIFT_MINUTES} min, "
          f"share >= {MIN_SHIFT_SHARE:.0%}, disparity >= {BLOCK_DISPARITY_PP} pp\n")

    rows = []
    for n, record in enumerate(ids, 1):
        beats = service.process_record(record, peaks="detected")
        probability = model.predict_proba(np.asarray(beats.features, float))[:, 1]
        flagged = probability >= threshold
        minute = np.floor((beats.r_peaks / beats.fs) / 60.0).astype(int)
        shift = template_shift(minute, beats.features[:, IDX["template_corr"]], flagged)
        wide = float(np.mean(beats.features[:, IDX["qrs_width_ms"]] >= 120.0))
        cv = float(np.nanmedian(beats.features[:, IDX["rr_local_cv"]]))
        burden = 100.0 * float(flagged.mean())

        fires = bool(
            shift
            and shift["nMinutes"] >= MIN_SHIFT_MINUTES
            and shift["beatShare"] >= MIN_SHIFT_SHARE
            and (shift["burdenInsidePct"] - shift["burdenOutsidePct"]) >= BLOCK_DISPARITY_PP
        )
        rows.append({
            "record": record,
            "paced_excluded": record in EXCLUDED_PACED,
            "burdenPredPct": round(burden, 2),
            "wideShare": round(wide, 3),
            "medianLocalCv": round(cv, 3),
            "shift": shift,
            "disparityPp": (
                round(shift["burdenInsidePct"] - shift["burdenOutsidePct"], 2) if shift else None
            ),
            "blocks": fires,
        })
        flag = "BLOCK" if fires else "     "
        detail = (
            f"shift {shift['startMinute']}-{shift['endMinute']} min, "
            f"share {shift['beatShare']:.2f}, corr {shift['templateCorr']:.2f}, "
            f"disparity {shift['burdenInsidePct'] - shift['burdenOutsidePct']:.1f} pp"
            if shift else "no low-correlation run"
        )
        print(f"[{n:2d}/{len(ids)}] {record} {flag} burden {burden:5.2f}% · {detail}")

    blocked = [row["record"] for row in rows if row["blocks"]]

    # Sensitivity: how many records fire as each threshold moves, holding the others.
    sensitivity = []
    for corr in (0.60, 0.70, 0.80):
        for minutes in (2, 3, 5):
            for share in (0.10, 0.15, 0.25):
                for disparity in (5.0, 8.0, 12.0):
                    fired = []
                    for row in rows:
                        shift = row["shift"]
                        if not shift:
                            continue
                        if (
                            shift["nMinutes"] >= minutes
                            and shift["beatShare"] >= share
                            and shift["templateCorr"] < corr
                            and (shift["burdenInsidePct"] - shift["burdenOutsidePct"]) >= disparity
                        ):
                            fired.append(row["record"])
                    sensitivity.append({
                        "corr": corr, "minutes": minutes, "share": share, "disparityPp": disparity,
                        "n": len(fired), "records": fired,
                    })

    non_blocked = [row for row in rows if not row["blocks"] and row["shift"]]
    closest = max(
        non_blocked,
        key=lambda row: (
            min(
                row["shift"]["beatShare"] / MIN_SHIFT_SHARE,
                (row["disparityPp"] or 0) / BLOCK_DISPARITY_PP,
                row["shift"]["nMinutes"] / MIN_SHIFT_MINUTES,
            )
        ),
        default=None,
    )

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "scope": (
            "All 48 MIT-BIH records, including the four AAMI-excluded paced records. "
            "Not an independent cohort: 117 is the record the thresholds were chosen from."
        ),
        "thresholds": {
            "template_corr_below": TEMPLATE_LOW,
            "min_minutes": MIN_SHIFT_MINUTES,
            "min_beat_share": MIN_SHIFT_SHARE,
            "min_disparity_pp": BLOCK_DISPARITY_PP,
        },
        "blocked": blocked,
        "n_records": len(rows),
        "n_blocked": len(blocked),
        "closest_non_blocked": None if closest is None else {
            "record": closest["record"],
            "beatShare": closest["shift"]["beatShare"],
            "disparityPp": closest["disparityPp"],
            "nMinutes": closest["shift"]["nMinutes"],
        },
        "sensitivity": sensitivity,
        "records": rows,
    }
    OUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print()
    print(f"blocked: {blocked} ({len(blocked)}/{len(rows)})")
    counts = {}
    for point in sensitivity:
        counts.setdefault(point["n"], 0)
        counts[point["n"]] += 1
    print(f"threshold grid: fires on {min(counts)}-{max(counts)} records across "
          f"{len(sensitivity)} combinations")
    print(f"wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
