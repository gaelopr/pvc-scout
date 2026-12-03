"""Reliability checks for a single analysis.

The classifier always returns a probability, so the interface has to decide when
that number should not be shown as a burden. These checks are measurements on the
signal and on the model's own inputs, not new diagnoses:

* ``template_shift`` — the per-patient template is the median beat of the record.
  When a contiguous stretch of the record has a different morphology, that
  template no longer describes it, and the template-similarity features (which
  carry a large part of the model's F1) are computed against the wrong beat.
  Record 117 is the documented failure: minutes 0-11 sit at ~35 % predicted
  burden, the rest of the record at ~0 %, and the flagged beats there have a
  template correlation of 0.31 against 0.98 elsewhere. The reference for the
  whole record is 0 %.
* ``wide_regular`` — a run of wide complexes at a near-constant rate is what a
  paced or ventricular escape rhythm looks like; it is reported as a suspicion,
  never as a diagnosis.
* ``signal_quality`` — uploads only: flatline, clipping, powerline hum and an
  implausible rate. A hard failure refuses to score.

Nothing here uses reference labels: the same code runs on a MIT-BIH record and on
an uploaded CSV.
"""
from __future__ import annotations

import numpy as np

from ecgpipe import FEATURE_NAMES

IDX = {name: i for i, name in enumerate(FEATURE_NAMES)}

TEMPLATE_LOW = 0.70      # template correlation below this = different morphology
MIN_MINUTE_BEATS = 5     # ignore minutes with too few beats for a stable median
MIN_SHIFT_MINUTES = 3    # a shift is a stretch, not a couple of stray beats
MIN_SHIFT_SHARE = 0.15   # ... covering at least this share of the record
BLOCK_DISPARITY_PP = 8.0 # ... and the model reads it more than this much higher
WIDE_MS = 120.0
REGULAR_CV = 0.06

# Per-beat explanations: a small, readable subset. The z-score is robust
# (median / MAD over the record), so one ectopic run does not move the yardstick.
REASON_FEATURES: list[tuple[str, str, str, float]] = [
    # feature, label, unit, decimals
    ("rr_ratio_prev", "RR / median", "x", 2),
    ("qrs_width_ms", "QRS width", "ms", 0),
    ("template_corr", "similarity to median beat", "", 2),
    ("qrs_amp_mv", "QRS amplitude", "mV", 2),
    ("hf_lf_energy_ratio", "high/low frequency energy", "", 2),
    ("seg_skew", "waveform skew", "", 2),
    ("rr_local_cv", "local RR variability", "", 3),
]


def _mad_scale(values: np.ndarray) -> float:
    finite = values[np.isfinite(values)]
    if finite.size < 5:
        return float("nan")
    return float(1.4826 * np.median(np.abs(finite - np.median(finite))))


def beat_reasons(features: np.ndarray, rows: np.ndarray, top: int = 3) -> list[list[dict]]:
    """Explain each flagged beat against the rest of its own record.

    This is a description of what is unusual about the beat, not a model
    attribution: the classifier is a gradient-boosted tree ensemble, and the
    interface says so where these chips are shown.
    """
    out: list[list[dict]] = []
    stats: dict[str, tuple[float, float]] = {}
    for name, *_ in REASON_FEATURES:
        column = features[:, IDX[name]]
        stats[name] = (float(np.nanmedian(column)), _mad_scale(column))

    for i in rows:
        scored: list[tuple[float, dict]] = []
        for name, label, unit, digits in REASON_FEATURES:
            value = float(features[i, IDX[name]])
            if not np.isfinite(value):
                continue
            centre, scale = stats[name]
            z = (value - centre) / scale if scale and np.isfinite(scale) else 0.0
            if not np.isfinite(z):
                continue
            scored.append((abs(z), {
                "feature": name,
                "label": label,
                "value": round(value, digits),
                "unit": unit,
                "z": round(float(z), 1),
                "direction": "higher" if z >= 0 else "lower",
            }))
        scored.sort(key=lambda item: item[0], reverse=True)
        out.append([item[1] for item in scored[:top]])
    return out


def burden_interval(minute_index: np.ndarray, flagged: np.ndarray,
                    n_boot: int = 1000, seed: int = 20261203) -> list[float] | None:
    """95 % interval for PVC burden, resampling minutes — not beats.

    Beats inside a minute are not independent (a run of bigeminy is one event),
    so the minutes are the resampling unit: each draw recomputes the pooled
    burden from a bootstrap sample of whole minutes. A record shorter than three
    minutes has too few units for an interval, and returns None rather than a
    number that pretends otherwise.
    """
    minutes, inverse = np.unique(minute_index, return_inverse=True)
    if minutes.size < 3:
        return None
    counts = np.bincount(inverse, minlength=minutes.size).astype(float)
    hits = np.bincount(inverse, weights=flagged.astype(float), minlength=minutes.size)
    rng = np.random.default_rng(seed)
    draws = rng.integers(0, minutes.size, size=(n_boot, minutes.size))
    denominator = counts[draws].sum(axis=1)
    numerator = hits[draws].sum(axis=1)
    burden = 100.0 * numerator / np.maximum(denominator, 1.0)
    low, high = np.percentile(burden, [2.5, 97.5])
    return [round(float(low), 2), round(float(high), 2)]


def template_shift(minute_index: np.ndarray, template_corr: np.ndarray,
                   flagged: np.ndarray) -> dict | None:
    """Longest stretch whose morphology differs from the record's median beat."""
    minutes = np.unique(minute_index)
    medians: dict[int, float] = {}
    for minute in minutes:
        mask = minute_index == minute
        if mask.sum() < MIN_MINUTE_BEATS:
            continue
        medians[int(minute)] = float(np.nanmedian(template_corr[mask]))
    low = sorted(minute for minute, value in medians.items()
                 if np.isfinite(value) and value < TEMPLATE_LOW)
    if not low:
        return None

    # Longest contiguous run of low-correlation minutes.
    best_start = best_end = low[0]
    start = previous = low[0]
    for minute in low[1:]:
        if minute == previous + 1:
            previous = minute
            continue
        if previous - start > best_end - best_start:
            best_start, best_end = start, previous
        start = previous = minute
    if previous - start > best_end - best_start:
        best_start, best_end = start, previous

    inside = (minute_index >= best_start) & (minute_index <= best_end)
    n_beats = int(template_corr.size)
    share = float(inside.sum() / n_beats) if n_beats else 0.0
    burden_inside = 100.0 * float(flagged[inside].mean()) if inside.any() else 0.0
    outside = ~inside
    burden_outside = 100.0 * float(flagged[outside].mean()) if outside.any() else 0.0
    return {
        "startMinute": int(best_start),
        "endMinute": int(best_end),
        "nMinutes": int(best_end - best_start + 1),
        "beatShare": round(share, 3),
        "templateCorr": round(float(np.nanmedian(template_corr[inside])), 3),
        "templateCorrOutside": (
            round(float(np.nanmedian(template_corr[outside])), 3) if outside.any() else None
        ),
        "burdenInsidePct": round(burden_inside, 2),
        "burdenOutsidePct": round(burden_outside, 2),
    }


def signal_quality(signal: np.ndarray, fs: int, r_peaks: np.ndarray) -> dict:
    """Flatline, clipping, hum and rate checks for an uploaded signal."""
    x = np.asarray(signal, float)
    x = x[np.isfinite(x)]
    flags: list[dict] = []
    if x.size < 2:
        return {"level": "bad", "flags": [], "metrics": {}}

    span = float(np.percentile(x, 99.5) - np.percentile(x, 0.5))
    # Flatline: longest identical run.
    changes = np.flatnonzero(np.diff(x) != 0)
    runs = np.diff(np.concatenate(([-1], changes, [x.size - 1])))
    longest_flat_s = float(runs.max() / fs) if runs.size else 0.0
    # Clipping: samples sitting exactly on the two extreme values.
    lo, hi = float(x.min()), float(x.max())
    clipped = float(np.mean((x <= lo) | (x >= hi)))
    # Powerline: fraction of spectral energy in 49-51 and 59-61 Hz.
    spectrum = np.abs(np.fft.rfft(x - x.mean())) ** 2
    freqs = np.fft.rfftfreq(x.size, d=1.0 / fs)
    total = float(spectrum.sum()) + 1e-12
    hum = float(spectrum[((freqs >= 49) & (freqs <= 51)) | ((freqs >= 59) & (freqs <= 61))].sum() / total)
    rr = np.diff(np.asarray(r_peaks, float)) / fs if len(r_peaks) > 1 else np.array([])
    bpm = float(60.0 / np.median(rr)) if rr.size else float("nan")

    def flag(ident: str, severity: str, title: str, detail: str) -> None:
        flags.append({"id": ident, "severity": severity, "title": title, "detail": detail})

    if longest_flat_s >= 3.0:
        flag("flatline", "bad", "Flat signal",
             f"{longest_flat_s:.1f} s in a row carry no change in amplitude. Nothing can be read there.")
    elif longest_flat_s >= 1.0:
        flag("flatline", "warn", "Flat stretch",
             f"{longest_flat_s:.1f} s in a row carry no change in amplitude.")
    if clipped >= 0.20:
        flag("clipping", "bad", "Signal saturates",
             f"{clipped * 100:.0f} % of samples sit on the minimum or maximum value; saturated beats cannot be measured.")
    elif clipped >= 0.05:
        flag("clipping", "warn", "Clipping",
             f"{clipped * 100:.0f} % of samples sit on the minimum or maximum value.")
    if span < 0.05:
        flag("amplitude", "bad", "Almost no signal",
             f"The signal spans {span * 1000:.0f} µV peak to peak; that is below anything a QRS complex produces.")
    elif span < 0.15:
        flag("amplitude", "warn", "Low amplitude",
             f"The signal spans {span * 1000:.0f} µV peak to peak; small complexes are easy to miss.")
    if hum >= 0.15:
        flag("hum", "warn", "Powerline hum",
             f"{hum * 100:.0f} % of the signal's energy sits at 50/60 Hz. The 60 Hz notch removes much of it, but check the strip.")
    if np.isfinite(bpm) and not (25.0 <= bpm <= 250.0):
        flag("rate", "bad", "Implausible heart rate",
             f"The detected rate is {bpm:.0f} bpm. Check the sampling rate and the units.")

    level = "bad" if any(f["severity"] == "bad" for f in flags) else (
        "warn" if flags else "ok")
    return {
        "level": level,
        "flags": flags,
        "metrics": {
            "flatlineS": round(longest_flat_s, 2),
            "clippingPct": round(clipped * 100, 1),
            "spanMv": round(span, 3),
            "humPct": round(hum * 100, 1),
            "bpm": round(bpm, 1) if np.isfinite(bpm) else None,
            "nBeats": int(len(r_peaks)),
        },
    }


def assess(beats, probability: np.ndarray, threshold: float,
           quality: dict | None = None) -> dict:
    """The reliability block attached to every analysis payload."""
    minute_index = np.floor((beats.r_peaks / beats.fs) / 60.0).astype(int)
    flagged = probability >= threshold
    features = beats.features
    shift = template_shift(minute_index, features[:, IDX["template_corr"]], flagged)
    ci = burden_interval(minute_index, flagged)

    gates: list[dict] = []
    if quality is not None:
        for item in quality["flags"]:
            gates.append({
                "id": item["id"],
                "severity": "block" if item["severity"] == "bad" else "warn",
                "title": item["title"],
                "detail": item["detail"],
            })

    if shift is not None and shift["nMinutes"] >= MIN_SHIFT_MINUTES \
            and shift["beatShare"] >= MIN_SHIFT_SHARE:
        disparity = shift["burdenInsidePct"] - shift["burdenOutsidePct"]
        span = f"{shift['startMinute']}:00-{shift['endMinute'] + 1}:00"
        if disparity >= BLOCK_DISPARITY_PP:
            gates.append({
                "id": "template_shift",
                "severity": "block",
                "title": "Morphology changes mid-record",
                "detail": (
                    f"Minutes {span} carry a different beat shape from the rest of the "
                    f"recording: median template correlation {shift['templateCorr']:.2f} there"
                    + (
                        f" against {shift['templateCorrOutside']:.2f} elsewhere"
                        if shift.get("templateCorrOutside") is not None
                        else ""
                    )
                    + f". The model reads {shift['burdenInsidePct']:.1f} % burden in that "
                    f"stretch and {shift['burdenOutsidePct']:.1f} % in the rest, so the "
                    "single-record template no longer describes this signal and the estimate "
                    "is not reported."
                ),
            })
        else:
            gates.append({
                "id": "template_shift",
                "severity": "warn",
                "title": "Two beat shapes in one record",
                "detail": (
                    f"Minutes {span} differ from the record's median beat (template "
                    f"correlation {shift['templateCorr']:.2f}); read those beats before "
                    "trusting the burden."
                ),
            })

    wide = features[:, IDX["qrs_width_ms"]]
    cv = features[:, IDX["rr_local_cv"]]
    wide_share = float(np.mean(wide >= WIDE_MS))
    regular = float(np.nanmedian(cv))
    if wide_share >= 0.5 and np.isfinite(regular) and regular <= REGULAR_CV:
        gates.append({
            "id": "wide_regular",
            "severity": "warn",
            "title": "Paced or ventricular rhythm suspected",
            "detail": (
                f"{wide_share:.0%} of beats are wide (≥ {WIDE_MS:.0f} ms) at a "
                f"near-constant rate (local RR variability {regular:.3f}). This model "
                "under-represents paced beats; verify the rhythm before using the number."
            ),
        })

    blocked = any(gate["severity"] == "block" for gate in gates)
    level = "poor" if blocked else ("warn" if gates else "ok")
    return {
        "level": level,
        "scoring": "refused" if blocked else "reported",
        "gates": gates,
        "templateShift": shift,
        "burdenCi95": ci,
        "quality": quality,
    }
