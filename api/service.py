"""Inference behind the PVC Scout web app.

This module is a thin wrapper around the evaluated pipeline in ``src/ecgpipe.py``
and the trained bundle in ``artifacts/model.joblib``. It re-implements no
science: filters, QRS detector, beat features and the classifier all come from
the code the evaluation in ``reports/`` was produced with.
"""
from __future__ import annotations

import hashlib
import io
import json
import sys
import threading
import uuid
from collections import OrderedDict
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

from ecgpipe import FEATURE_NAMES, build_beat_set, load_ecg_csv, process_record  # noqa: E402

try:  # imported as a package (api.service) or run from api/ directly
    from .reliability import assess as assess_reliability
    from .reliability import beat_reasons, signal_quality
except ImportError:  # pragma: no cover - script use
    from reliability import assess as assess_reliability
    from reliability import beat_reasons, signal_quality

ART = ROOT / "artifacts"
REP = ROOT / "reports"
DATA = ROOT / "data" / "mitdb"
FEATURE_INDEX = {name: i for i, name in enumerate(FEATURE_NAMES)}

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_CACHE = 8
STRIP_SPAN_S = 12.0
# The review list is capped only to bound the JSON payload: a 30-minute record at
# 50% burden has ~1,900 flagged beats, and truncating would hide the later ones
# from the table, its sorting and its CSV export.
MAX_FLAGGED_ROWS = 3000


class UnusableSignal(ValueError):
    """A readable input that nevertheless cannot be scored."""


class UnknownRecord(LookupError):
    """A record id that is not in the local MIT-BIH copy."""


# --------------------------------------------------------------------------- #
# Model bundle and cached analyses
# --------------------------------------------------------------------------- #
_BUNDLE: dict | None = None
_BUNDLE_LOCK = threading.Lock()
_CACHE: "OrderedDict[str, dict]" = OrderedDict()
_CACHE_LOCK = threading.Lock()


def bundle() -> dict:
    global _BUNDLE
    if _BUNDLE is None:
        path = ART / "model.joblib"
        if not path.exists():
            raise RuntimeError(
                "artifacts/model.joblib is missing. Run `python src/train_eval.py` first."
            )
        with _BUNDLE_LOCK:
            if _BUNDLE is None:
                _BUNDLE = joblib.load(path)
    return _BUNDLE


def default_threshold() -> float:
    return float(bundle()["threshold"])


def _remember(analysis_id: str, entry: dict) -> None:
    with _CACHE_LOCK:
        _CACHE[analysis_id] = entry
        _CACHE.move_to_end(analysis_id)
        while len(_CACHE) > MAX_CACHE:
            _CACHE.popitem(last=False)


def _recall(analysis_id: str) -> dict | None:
    with _CACHE_LOCK:
        entry = _CACHE.get(analysis_id)
        if entry is not None:
            _CACHE.move_to_end(analysis_id)
        return entry


def cache_size() -> int:
    with _CACHE_LOCK:
        return len(_CACHE)


def reset_cache() -> None:
    """Drop cached analyses. Used by tests and after a failed model reload."""
    with _CACHE_LOCK:
        _CACHE.clear()


def _score(beats) -> dict:
    probability = bundle()["model"].predict_proba(np.asarray(beats.features, float))[:, 1]
    return {"beats": beats, "prob": probability}


def _num(value, digits: int = 3):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return round(number, digits) if np.isfinite(number) else None


# --------------------------------------------------------------------------- #
# Payload assembly
# --------------------------------------------------------------------------- #
def _timeline(t_min: np.ndarray, reference: np.ndarray | None, predicted: np.ndarray,
              bin_min: float = 1.0) -> list[dict]:
    """PVC burden per minute of recording, in percent."""
    if t_min.size == 0:
        return []
    edges = np.arange(0, float(t_min.max()) + bin_min, bin_min)
    which = np.clip(np.digitize(t_min, edges) - 1, 0, len(edges) - 2)
    points: list[dict] = []
    for b in range(len(edges) - 1):
        mask = which == b
        if not mask.any():
            continue
        points.append({
            "t": round(float(edges[b]), 2),
            "pred": round(100.0 * float(predicted[mask].mean()), 2),
            "ref": None if reference is None else round(100.0 * float(reference[mask].mean()), 2),
        })
    return points


def _strip(entry: dict, start_s: float, span_s: float = STRIP_SPAN_S) -> dict:
    beats = entry["beats"]
    fs = beats.fs
    duration = beats.duration_s
    span_s = float(min(max(span_s, 2.0), max(duration, 2.0)))
    start_s = float(min(max(start_s, 0.0), max(duration - span_s, 0.0)))
    i0 = int(round(start_s * fs))
    i1 = int(min(len(beats.clean), round((start_s + span_s) * fs)))
    if i1 <= i0:
        i1 = min(len(beats.clean), i0 + 1)

    in_window = np.flatnonzero((beats.r_peaks >= i0) & (beats.r_peaks < i1))
    marks = [{
        "t": round(float(beats.r_peaks[i] / fs), 3),
        "p": round(float(entry["prob"][i]), 3),
        "flagged": bool(entry["prob"][i] >= entry["_threshold"]),
        "ref": int(beats.labels[i]) if beats.has_reference else None,
    } for i in in_window]

    return {
        "startS": round(float(i0 / fs), 3),
        "spanS": round(float((i1 - i0) / fs), 3),
        "fs": int(fs),
        "signal": [round(float(v), 3) for v in beats.clean[i0:i1]],
        "beats": marks,
    }


def _flagged_rows(entry: dict, mask: np.ndarray, predicted: np.ndarray) -> list[dict]:
    beats = entry["beats"]
    fs = beats.fs
    feats = beats.features
    index = np.flatnonzero(predicted & mask)[:MAX_FLAGGED_ROWS]
    reasons = beat_reasons(feats, index)
    rows: list[dict] = []
    for i, why in zip(index, reasons):
        rows.append({
            "t": round(float(beats.r_peaks[i] / fs), 2),
            "p": round(float(entry["prob"][i]), 3),
            "ref": beats.symbols[i] if beats.has_reference else None,
            "rrPrevMs": _num(feats[i, FEATURE_INDEX["rr_prev_ms"]], 0),
            "rrRatio": _num(feats[i, FEATURE_INDEX["rr_ratio_prev"]], 2),
            "qrsMs": _num(feats[i, FEATURE_INDEX["qrs_width_ms"]], 0),
            # What makes this beat unusual against the rest of its own record.
            # A description of the beat, not a model attribution.
            "reasons": why,
        })
    return rows


def build_payload(analysis_id: str, entry: dict, threshold: float,
                  strip_start: float | None = None) -> dict:
    beats = entry["beats"]
    entry["_threshold"] = threshold
    predicted = entry["prob"] >= threshold

    if beats.has_reference:
        mask = beats.labels >= 0
    else:
        mask = np.ones(len(beats.labels), dtype=bool)

    truth = beats.labels[mask] == 1
    call = predicted[mask]
    tp = int((truth & call).sum())
    fp = int((~truth & call).sum())
    fn = int((truth & ~call).sum())

    sensitivity = tp / (tp + fn) if (tp + fn) else None
    ppv = tp / (tp + fp) if (tp + fp) else None
    burden_pred = 100.0 * float(call.mean()) if call.size else None
    burden_ref = 100.0 * float(truth.mean()) if (beats.has_reference and truth.size) else None

    duration = beats.duration_s
    start = min(300.0, max(duration - STRIP_SPAN_S, 0.0)) if strip_start is None else strip_start
    t_all = beats.r_peaks / beats.fs

    # Reliability is measured on the same inputs the classifier saw. When a gate
    # blocks, the burden is not reported: the payload says why, and every other
    # number (timeline, beats, strip) stays so a reviewer can check the evidence.
    reliability = assess_reliability(beats, entry["prob"], threshold, entry.get("quality"))
    if reliability["scoring"] == "refused":
        burden_pred = None

    return {
        "id": analysis_id,
        "source": entry["source"],
        "label": entry["label"],
        "record": entry.get("record"),
        "fs": int(beats.fs),
        "durationS": round(float(duration), 2),
        "lead": beats.lead,
        "nBeats": int(mask.sum()),
        "beatsDetected": int(len(beats.r_peaks)),
        "threshold": round(float(threshold), 4),
        "burdenPredPct": _num(burden_pred, 2),
        "burdenRefPct": _num(burden_ref, 2),
        "beatsFlagged": int(call.sum()),
        "sensitivity": _num(sensitivity, 4),
        "ppv": _num(ppv, 4),
        "detection": {
            "tp": int(beats.det_tp), "fp": int(beats.det_fp), "fn": int(beats.det_fn),
        } if beats.has_reference else None,
        "timeline": _timeline(t_all[mask] / 60.0,
                              truth.astype(float) if beats.has_reference else None,
                              call.astype(float)),
        "strip": _strip(entry, float(start)),
        "flagged": _flagged_rows(entry, mask, predicted),
        "flaggedTotal": int(call.sum()),
        "reliability": reliability,
    }


# --------------------------------------------------------------------------- #
# Public entry points
# --------------------------------------------------------------------------- #
def analyze_record(record: str, threshold: float) -> dict:
    record = str(record).strip()
    if not record.isdigit():
        raise UnusableSignal("A MIT-BIH record id looks like 200.")
    if not DATA.exists():
        raise UnusableSignal(
            "data/mitdb is missing on the server. Run `python src/download_data.py` first."
        )
    if not (DATA / f"{record}.hea").exists():
        raise UnknownRecord(f"Record {record} is not in the local MIT-BIH copy.")

    analysis_id = f"rec-{record}"
    entry = _recall(analysis_id)
    if entry is None:
        beats = process_record(record, peaks="detected")
        entry = {"source": "record", "label": f"Record {record}", "record": record, **_score(beats)}
        _remember(analysis_id, entry)
    return build_payload(analysis_id, entry, threshold)


def _upload_analysis_id(request_id: str | None) -> str:
    """A client-supplied id makes an upload retry idempotent.

    The browser keeps one id for every attempt of the same file (cold start,
    proxy timeout), so the retry finds the cached run instead of spending another
    few seconds and leaving a second analysis behind. Without an id the behaviour
    is unchanged: a fresh analysis per request.
    """
    if request_id is None:
        return f"up-{uuid.uuid4().hex[:10]}"
    clean = "".join(ch for ch in str(request_id) if ch.isalnum())[:32]
    if len(clean) < 8:
        raise UnusableSignal("An upload id must carry at least 8 letters or digits.")
    return f"up-{clean}"


def _upload_digest(payload: bytes, fs_in: float, units: str) -> str:
    """What the analysis depends on, so a reused id cannot serve another file."""
    body = hashlib.sha256(payload).hexdigest()[:20]
    return f"{body}:{int(round(float(fs_in)))}:{units}"


def analyze_upload(payload: bytes, fs_in: float, units: str, threshold: float,
                   request_id: str | None = None) -> dict:
    if not payload:
        raise UnusableSignal("That file is empty.")
    if len(payload) > MAX_UPLOAD_BYTES:
        raise UnusableSignal(
            f"That file is {len(payload) / 1024 / 1024:.1f} MB; the limit is "
            f"{MAX_UPLOAD_BYTES // 1024 // 1024} MB."
        )
    if not (50 <= float(fs_in) <= 2000):
        raise UnusableSignal("Sampling rate must be between 50 and 2000 Hz.")

    analysis_id = _upload_analysis_id(request_id)
    digest = _upload_digest(payload, fs_in, units)
    existing = _recall(analysis_id)
    if existing is not None:
        if existing.get("digest") != digest:
            raise UnusableSignal(
                "That upload id was already used for a different file or sampling rate. "
                "Start a new analysis instead of reusing the retry id."
            )
        # The same bytes, retried: rebuild the payload at the current threshold
        # from the cached run. No second parse, detection, featurisation or score.
        return build_payload(analysis_id, existing, threshold)

    # load_ecg_csv accepts a path or a file-like object; bytes would be read as a path.
    try:
        signal, fs = load_ecg_csv(io.BytesIO(payload), float(fs_in), units=units)
    except ValueError as exc:
        # Parsing problems are user errors, not server errors.
        raise UnusableSignal(str(exc)) from exc
    beats = build_beat_set(signal, fs, rec_id="upload", lead="uploaded")
    if beats.duration_s < 10:
        raise UnusableSignal(
            f"Signal is only {beats.duration_s:.1f} s long; at least 10 s is needed for a "
            "stable per-record rhythm template."
        )
    if len(beats.r_peaks) == 0:
        raise UnusableSignal(
            "No QRS complexes were detected in this signal. Check the sampling rate and that "
            "the file holds raw ECG amplitudes rather than, say, RR intervals."
        )

    quality = signal_quality(signal, fs, beats.r_peaks)
    if quality["level"] == "bad":
        # A number computed on a saturated or flat signal is worse than no number:
        # refuse, and say which check failed rather than returning a silent 0 %.
        reason = next(item for item in quality["flags"] if item["severity"] == "bad")
        raise UnusableSignal(f"{reason['title']}: {reason['detail']}")

    entry = {"source": "upload", "label": "Uploaded signal", "record": None,
             "quality": quality, "digest": digest, **_score(beats)}
    _remember(analysis_id, entry)
    return build_payload(analysis_id, entry, threshold)


def strip_window(
    analysis_id: str,
    start_s: float,
    span_s: float = STRIP_SPAN_S,
    threshold: float | None = None,
) -> dict:
    entry = _recall(analysis_id)
    if entry is None and analysis_id.startswith("rec-"):
        # The cache is small on purpose. A database record can always be rebuilt from
        # disk, so eviction must not break scrolling an old analysis. Uploads cannot:
        # their bytes are not kept, and they expire with the cache.
        record = analysis_id[len("rec-"):]
        if record.isdigit():
            # Rebuild at the run's own threshold so the marks match what was shown.
            analyze_record(record, threshold if threshold is not None else default_threshold())
            entry = _recall(analysis_id)
    if entry is None:
        raise UnusableSignal(
            "That analysis is no longer in memory. Uploads are not stored on the server; "
            f"run the analysis again (the service keeps the last {MAX_CACHE} analyses)."
        )
    return _strip(entry, float(start_s), float(span_s))


def records_payload() -> dict:
    """Per-record held-out results, so the UI can browse and compare records."""
    per_record = pd.read_csv(REP / "per_record_test.csv")

    def optional(value, digits: int = 3):
        return None if pd.isna(value) else round(float(value), digits)

    rows = [{
        "record": str(row.record),
        "nBeats": int(row.n_beats),
        "pvcRef": int(row.pvc_ref),
        "pvcPred": int(row.pvc_pred),
        "sensitivity": optional(row.sensitivity),
        "ppv": optional(row.ppv),
        "burdenRefPct": round(float(row.burden_ref_pct), 2),
        "burdenPredPct": round(float(row.burden_pred_pct), 2),
        "burdenErrPp": round(float(row.burden_err_pp), 2),
    } for row in per_record.itertuples()]
    rows.sort(key=lambda row: int(row["record"]))

    return {"rows": rows, "threshold": round(default_threshold(), 5)}


def metrics_payload() -> dict:
    metrics = json.loads((REP / "metrics.json").read_text(encoding="utf-8"))
    comparison = pd.read_csv(REP / "model_comparison.csv")
    per_record = pd.read_csv(REP / "per_record_test.csv")
    gbdt = metrics["models"]["gbdt_all"]

    worst = per_record.reindex(
        per_record["burden_err_pp"].abs().sort_values(ascending=False).index
    ).head(5)

    return {
        "records": metrics["protocol"]["test_records"],
        "threshold": round(float(gbdt["threshold"]), 5),
        "counts": metrics["counts"],
        "prevalencePct": round(float(metrics["test_prevalence_pct"]), 2),
        "qrs": {
            "sensitivity": round(float(metrics["qrs_detection"]["pooled"]["sensitivity"]), 4),
            "ppv": round(float(metrics["qrs_detection"]["pooled"]["ppv"]), 4),
            "beats": int(metrics["qrs_detection"]["pooled"]["beats"]),
        },
        "gbdt": {
            "test": gbdt["test"],
            "ci95": gbdt["test_ci95"],
            "burdenMaePp": round(float(gbdt["burden_mae_pp"]), 2),
        },
        "oracle": {
            "sensitivity": round(float(metrics["peak_oracle"]["gbdt_all"]["test"]["sensitivity"]), 4),
            "ppv": round(float(metrics["peak_oracle"]["gbdt_all"]["test"]["ppv"]), 4),
        },
        "no202": {
            "sensitivity": round(float(metrics["sensitivity_no_202"]["sensitivity"]), 4),
            "ppv": round(float(metrics["sensitivity_no_202"]["ppv"]), 4),
        },
        "comparison": [{
            "model": row.model,
            "nFeatures": int(row.n_features),
            "threshold": round(float(row.threshold), 4),
            "valF1": round(float(row.val_f1), 4),
            "sensitivity": round(float(row.test_sensitivity), 4),
            "ppv": round(float(row.test_ppv), 4),
            "f1": round(float(row.test_f1), 4),
            "specificity": round(float(row.test_specificity), 4),
            "burdenMaePp": round(float(row.burden_mae_pp), 2),
        } for row in comparison.itertuples()],
        "worst": [{
            "record": str(row.record),
            "nBeats": int(row.n_beats),
            "pvcRef": int(row.pvc_ref),
            "pvcPred": int(row.pvc_pred),
            "burdenRefPct": round(float(row.burden_ref_pct), 2),
            "burdenPredPct": round(float(row.burden_pred_pct), 2),
            "burdenErrPp": round(float(row.burden_err_pp), 2),
        } for row in worst.itertuples()],
    }


# --------------------------------------------------------------------------- #
# Cohort analysis: the same model over every held-out record at any threshold
# --------------------------------------------------------------------------- #
_COHORT_LOCK = threading.Lock()
_COHORT: dict | None = None

# The shipped threshold was chosen on DS1 validation. These points exist so a
# reader can see what moving it would cost, not to re-tune it on the test set.
CURVE_THRESHOLDS = [round(float(t), 5) for t in np.geomspace(0.002, 0.2, 14)]


def _cohort_data() -> dict:
    """Per-beat probabilities for every annotated beat of every record.

    Loaded from artifacts/beats_detected.npz, which src/run_pipeline.py wrote and
    src/train_eval.py scored. Re-scoring it here reproduces the published
    test numbers exactly (covered by tests/test_cohort.py).
    """
    global _COHORT
    if _COHORT is None:
        with _COHORT_LOCK:
            if _COHORT is None:
                path = ART / "beats_detected.npz"
                if not path.exists():
                    raise UnusableSignal(
                        "artifacts/beats_detected.npz is missing on the server. "
                        "Run `python src/run_pipeline.py` first."
                    )
                data = np.load(path, allow_pickle=False)
                features = np.asarray(data["X"], dtype=float)
                labels = np.asarray(data["y"]).astype(int)
                records = np.asarray(data["record"]).astype(str)
                if features.shape[1] != len(FEATURE_NAMES):
                    raise UnusableSignal(
                        "The stored beat features do not match the model's feature set; "
                        "rebuild them with `python src/run_pipeline.py`."
                    )
                probability = bundle()["model"].predict_proba(features)[:, 1]
                _COHORT = {
                    "labels": labels,
                    "probability": probability,
                    "groups": {rec: np.flatnonzero(records == rec) for rec in np.unique(records)},
                }
    return _COHORT


def _summarise(truth: np.ndarray, call: np.ndarray) -> dict:
    tp = int((truth & call).sum())
    fp = int((~truth & call).sum())
    fn = int((truth & ~call).sum())
    sensitivity = tp / (tp + fn) if (tp + fn) else None
    ppv = tp / (tp + fp) if (tp + fp) else None
    f1 = (2 * sensitivity * ppv / (sensitivity + ppv)
          if sensitivity and ppv else 0.0)
    burden_ref = 100.0 * float(truth.mean()) if truth.size else None
    burden_pred = 100.0 * float(call.mean()) if call.size else None
    return {
        "tp": tp, "fp": fp, "fn": fn,
        "sensitivity": _num(sensitivity, 4),
        "ppv": _num(ppv, 4),
        "f1": _num(f1, 4),
        "burdenRefPct": _num(burden_ref, 2),
        "burdenPredPct": _num(burden_pred, 2),
        "burdenErrPp": _num((burden_pred or 0.0) - (burden_ref or 0.0), 2),
        "nBeats": int(truth.size),
        "pvcRef": int(truth.sum()),
        "pvcPred": int(call.sum()),
    }


def cohort_payload(records: list[str] | None, threshold: float) -> dict:
    """Held-out results at an arbitrary operating point.

    Restricted to the DS2 test records: scored on anything else (training or
    validation records) the numbers would not mean what the caller thinks.
    """
    protocol = json.loads((REP / "protocol.json").read_text(encoding="utf-8"))
    test_records = [str(r) for r in protocol["test_records"]]

    if records:
        unknown = [r for r in records if str(r) not in test_records]
        if unknown:
            raise UnusableSignal(
                "Only held-out test records can be compared. Unknown: "
                + ", ".join(sorted(set(str(r) for r in unknown)))
            )
        selected = [str(r) for r in records]
    else:
        selected = list(test_records)

    data = _cohort_data()
    labels, probability, groups = data["labels"], data["probability"], data["groups"]

    rows = []
    tp = fp = fn = 0
    errors: list[float] = []
    for record in selected:
        index = groups.get(record)
        if index is None:
            raise UnusableSignal(f"Record {record} has no stored beats.")
        summary = _summarise(labels[index] == 1, probability[index] >= threshold)
        rows.append({"record": record, **summary})
        tp += summary["tp"]
        fp += summary["fp"]
        fn += summary["fn"]
        errors.append(abs(summary["burdenErrPp"] or 0.0))

    sensitivity = tp / (tp + fn) if (tp + fn) else None
    ppv = tp / (tp + fp) if (tp + fp) else None
    aggregate = {
        "nRecords": len(selected),
        "nBeats": sum(row["nBeats"] for row in rows),
        "pvcRef": sum(row["pvcRef"] for row in rows),
        "pvcPred": sum(row["pvcPred"] for row in rows),
        "tp": tp, "fp": fp, "fn": fn,
        "sensitivity": _num(sensitivity, 4),
        "ppv": _num(ppv, 4),
        "f1": _num(2 * sensitivity * ppv / (sensitivity + ppv), 4) if sensitivity and ppv else 0.0,
        "burdenMaePp": _num(float(np.mean(errors)), 2) if errors else None,
    }

    curve = []
    for point in CURVE_THRESHOLDS:
        point_tp = point_fp = point_fn = 0
        point_errors = []
        for record in selected:
            index = groups[record]
            truth = labels[index] == 1
            call = probability[index] >= point
            point_tp += int((truth & call).sum())
            point_fp += int((~truth & call).sum())
            point_fn += int((truth & ~call).sum())
            point_errors.append(abs(100.0 * float(call.mean()) - 100.0 * float(truth.mean())))
        point_sens = point_tp / (point_tp + point_fn) if (point_tp + point_fn) else None
        point_ppv = point_tp / (point_tp + point_fp) if (point_tp + point_fp) else None
        curve.append({
            "threshold": point,
            "sensitivity": _num(point_sens, 4),
            "ppv": _num(point_ppv, 4),
            "f1": _num(2 * point_sens * point_ppv / (point_sens + point_ppv), 4)
            if point_sens and point_ppv else 0.0,
            "burdenMaePp": _num(float(np.mean(point_errors)), 2),
        })

    return {
        "threshold": round(float(threshold), 4),
        "shippedThreshold": round(default_threshold(), 4),
        "records": rows,
        "aggregate": aggregate,
        "curve": curve,
        "selected": selected,
    }
