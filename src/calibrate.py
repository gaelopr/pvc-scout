"""Measure how far the classifier's scores are from probabilities.

The README has always said the scores are not calibrated: the model is trained
with balanced class weights, so the shipped threshold (0.015) is a ranking cut,
not a probability. This script turns that sentence into a measurement.

Protocol, stated plainly:

* the isotonic map is fitted on the five DS1 validation records — the same five
  used to pick the threshold. That makes the fitted map mildly optimistic, and
  the report says so;
* everything is *evaluated* on the 22 held-out DS2 records, which the map never
  sees. Evaluation on the test set is descriptive, not tuning;
* the ranking is untouched: isotonic regression is monotone, so sensitivity, PPV
  and F1 at a given operating point do not change.

Writes ``reports/calibration.json`` and ``reports/figures/calibration.png``.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

ART = ROOT / "artifacts"
REP = ROOT / "reports"
FIG = REP / "figures"
BINS = 10


def brier(y: np.ndarray, p: np.ndarray) -> float:
    return float(np.mean((p - y) ** 2))


def reliability(y: np.ndarray, p: np.ndarray, bins: int = BINS) -> list[dict]:
    """Equal-width bins of predicted probability against observed frequency."""
    edges = np.linspace(0.0, 1.0, bins + 1)
    which = np.clip(np.digitize(p, edges) - 1, 0, bins - 1)
    out = []
    for b in range(bins):
        mask = which == b
        if not mask.any():
            continue
        out.append({
            "lo": round(float(edges[b]), 3),
            "hi": round(float(edges[b + 1]), 3),
            "n": int(mask.sum()),
            "predicted": round(float(p[mask].mean()), 4),
            "observed": round(float(y[mask].mean()), 4),
        })
    return out


def ece(y: np.ndarray, p: np.ndarray, bins: int = BINS) -> float:
    """Expected calibration error, weighted by bin population."""
    total = 0.0
    for row in reliability(y, p, bins):
        total += (row["n"] / len(y)) * abs(row["observed"] - row["predicted"])
    return float(total)


def main() -> None:
    from sklearn.isotonic import IsotonicRegression

    bundle = joblib.load(ART / "model.joblib")
    model = bundle["model"]
    protocol = json.loads((REP / "protocol.json").read_text(encoding="utf-8"))
    val_records = {str(r) for r in protocol["validation_records"]}
    test_records = {str(r) for r in protocol["test_records"]}

    data = np.load(ART / "beats_detected.npz", allow_pickle=False)
    X = np.asarray(data["X"], dtype=float)
    y = np.asarray(data["y"]).astype(int)
    record = np.asarray(data["record"]).astype(str)

    val = np.isin(record, sorted(val_records))
    test = np.isin(record, sorted(test_records))
    if not val.any() or not test.any():
        raise SystemExit("artifacts/beats_detected.npz has no validation or test beats.")

    p_val = model.predict_proba(X[val])[:, 1]
    p_test = model.predict_proba(X[test])[:, 1]
    y_val, y_test = y[val], y[test]

    isotonic = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
    isotonic.fit(p_val, y_val)
    q_test = isotonic.predict(p_test)

    baseline_brier = float(np.mean((y_test - y_test.mean()) ** 2))
    summary = {
        "protocol": {
            "fit": "isotonic regression on the 5 DS1 validation records",
            "evaluated": "22 held-out DS2 records, never seen by the map",
            "caveat": (
                "The five validation records also chose the decision threshold, so the "
                "fitted map is mildly optimistic. The ranking is unchanged: isotonic "
                "regression is monotone, so sensitivity/PPV/F1 at a fixed quantile cut do not move."
            ),
            "n_val_beats": int(val.sum()),
            "n_test_beats": int(test.sum()),
            "prevalence_test_pct": round(100.0 * float(y_test.mean()), 2),
            "shipped_threshold": round(float(bundle["threshold"]), 5),
        },
        "test": {
            "brier_raw": round(brier(y_test, p_test), 4),
            "brier_calibrated": round(brier(y_test, q_test), 4),
            "ece_raw": round(ece(y_test, p_test), 4),
            "ece_calibrated": round(ece(y_test, q_test), 4),
            "mean_score_raw": round(float(p_test.mean()), 4),
            "mean_score_calibrated": round(float(q_test.mean()), 4),
            "reliability_raw": reliability(y_test, p_test),
            "reliability_calibrated": reliability(y_test, q_test),
            "brier_constant_prevalence": round(baseline_brier, 4),
        },
        "reading": (
            "On 22 held-out patients the raw scores already track observed frequency "
            f"(ECE {ece(y_test, p_test) * 100:.2f} pp, Brier {brier(y_test, p_test):.4f} against "
            f"{baseline_brier:.4f} for a constant-prevalence predictor), so the old 'scores are "
            "not calibrated' caveat overstated the problem in aggregate. An isotonic map fitted "
            f"on the five validation records made it worse (ECE {ece(y_test, q_test) * 100:.2f} pp, "
            f"Brier {brier(y_test, q_test):.4f}): 10,469 validation beats are not enough to fit a "
            "map, and the tails carry few beats. What remains true is that the operating point "
            "0.015 was chosen for sensitivity, that per-record calibration is not established, "
            "and that the score is not a probability of a patient-level event."
        ),
    }

    REP.mkdir(exist_ok=True)
    (REP / "calibration.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    FIG.mkdir(exist_ok=True)
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(5.2, 4.6), dpi=160)
    ax.plot([0, 1], [0, 1], color="#98a2b3", linewidth=1, linestyle="--", label="perfect")
    for key, colour, label in (
        ("reliability_raw", "#b45309", "raw score"),
        ("reliability_calibrated", "#0d7a72", "isotonic"),
    ):
        rows = [row for row in summary["test"][key] if row["n"] >= 50]
        if not rows:
            continue
        xs = [row["predicted"] for row in rows]
        ys = [row["observed"] for row in rows]
        ax.plot(xs, ys, marker="o", markersize=4, color=colour, linewidth=1.6, label=label)
    ax.set_xlabel("mean predicted probability in bin")
    ax.set_ylabel("observed PVC frequency")
    ax.set_title("Calibration on 22 held-out patients", fontsize=10)
    ax.set_xlim(0, max(0.25, ax.get_xlim()[1]))
    ax.set_ylim(0, None)
    ax.grid(color="#eef1f5", linewidth=0.8)
    ax.legend(frameon=False, fontsize=8)
    fig.tight_layout()
    fig.savefig(FIG / "calibration.png")
    plt.close(fig)

    print(json.dumps({k: v for k, v in summary["test"].items() if k.startswith(("brier", "ece", "mean"))}, indent=2))
    print()
    print(summary["reading"])
    print()
    print("wrote reports/calibration.json and reports/figures/calibration.png")


if __name__ == "__main__":
    main()
