"""ECG signal-processing core for the PVC-burden pipeline.

Everything here is deterministic and runs on a CPU. The module implements:

  1. Load a MIT-BIH record (lead II / MLII when present).
  2. Preprocess: 60 Hz notch + 0.5-40 Hz zero-phase band-pass (morphology view),
     plus a 5-15 Hz band for QRS detection.
  3. A Pan-Tompkins-style QRS detector with adaptive SPKI/NPKI thresholds and
     search-back, so the whole pipeline is evaluated end-to-end on our own peak
     detections rather than on the reference annotations.
  4. Beat segmentation + feature extraction (morphology, QRS width, RR timing)
     and matching of detected beats to the cardiologist reference labels.

Reference labels come from the MIT-BIH .atr annotations (two independent
cardiologists, disagreements adjudicated).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import wfdb
from scipy import signal as sps
from scipy.stats import kurtosis, skew

FS = 360  # Hz, MIT-BIH sampling rate
DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "mitdb"

# Annotations that mark a beat (as opposed to rhythm / quality / comment marks).
BEAT_SYMBOLS = set("NLRVAaJSejEf/")
# Symbols treated as "ventricular ectopic" (the target class).
VENTRICULAR_SYMBOLS = {"V", "E"}
# Fusion beats ('F') are excluded from training and scoring: they are a
# transitional morphology between a sinus and a ventricular beat and are the
# least reproducible label in the database. Documented in the limitations.
EXCLUDED_SYMBOLS = {"F"}

FEATURE_NAMES = [
    # timing (RR) features -- all in ms or unitless ratios
    "rr_prev_ms",
    "rr_next_ms",
    "rr_ratio_prev",
    "rr_ratio_next",
    "rr_pause_ratio",
    "rr_abs_diff_ms",
    "rr_local_cv",
    "hr_bpm",
    # morphology features
    "qrs_width_ms",
    "qrs_amp_mv",
    "r_amp_mv",
    "max_slope_mvs",
    "min_slope_mvs",
    "qrs_area_mvs",
    "hf_lf_energy_ratio",
    "seg_skew",
    "seg_kurtosis",
    "zero_crossings",
    "template_corr",
    "template_resid",
]
RR_FEATURES = FEATURE_NAMES[:8]
MORPH_FEATURES = FEATURE_NAMES[8:]


# --------------------------------------------------------------------------- #
# Filtering
# --------------------------------------------------------------------------- #
def notch(x: np.ndarray, fs: int = FS, f0: float = 60.0, q: float = 30.0) -> np.ndarray:
    b, a = sps.iirnotch(f0, q, fs)
    return sps.filtfilt(b, a, x)


def bandpass(x: np.ndarray, lo: float, hi: float, fs: int = FS, order: int = 3) -> np.ndarray:
    sos = sps.butter(order, [lo, hi], btype="band", fs=fs, output="sos")
    return sps.sosfiltfilt(sos, x)


def preprocess(x: np.ndarray, fs: int = FS) -> np.ndarray:
    """Remove baseline wander / powerline hum for morphology analysis."""
    return bandpass(notch(x, fs), 0.5, 40.0, fs, order=3)


# --------------------------------------------------------------------------- #
# QRS detection (Pan-Tompkins family)
# --------------------------------------------------------------------------- #
def detect_r_peaks(x: np.ndarray, fs: int = FS) -> tuple[np.ndarray, np.ndarray]:
    """Return (r_peak_sample_indices, integrated_energy_signal).

    Derivative -> squaring -> 150 ms moving-window integration, then peak
    picking with adaptive signal/noise thresholds (SPKI, NPKI) and a
    search-back pass for missed beats after long RR gaps.
    """
    y = bandpass(x, 5.0, 15.0, fs, order=2)
    d = np.diff(y, prepend=y[0])
    mwi = np.convolve(d**2, np.ones(int(round(0.150 * fs))) / int(round(0.150 * fs)), mode="same")

    peaks, _ = sps.find_peaks(mwi, distance=int(0.20 * fs))
    if peaks.size == 0:
        return np.array([], dtype=int), mwi

    init_n = int(2.0 * fs)
    init_peaks = peaks[peaks < init_n]
    if init_peaks.size < 2:
        init_n = int(5.0 * fs)
        init_peaks = peaks[peaks < init_n]
    if init_peaks.size == 0:
        init_peaks = peaks[:2]

    spki = 0.25 * float(np.max(mwi[init_peaks]))
    npki = 0.5 * float(np.mean(mwi[:init_n]))
    refractory = int(0.20 * fs)

    accepted: list[int] = []
    rr_recent: list[int] = []
    rejected: list[tuple[int, float]] = []

    for p in peaks:
        v = float(mwi[p])
        thr1 = npki + 0.25 * (spki - npki)

        # search-back: a long gap since the last beat means we may have missed one
        if accepted and rr_recent:
            rr_avg = float(np.mean(rr_recent[-8:]))
            if p - accepted[-1] > 1.66 * rr_avg:
                thr2 = 0.5 * thr1
                gap = [(pp, vv) for pp, vv in rejected if pp - accepted[-1] > refractory and vv > thr2]
                if gap:
                    pbest, vbest = max(gap, key=lambda t: t[1])
                    accepted.append(pbest)
                    spki = 0.25 * vbest + 0.75 * spki
                    rr_recent.append(accepted[-1] - accepted[-2])
                    rejected = [(pp, vv) for pp, vv in rejected if pp > pbest]

        if v > thr1:
            if accepted and p - accepted[-1] < refractory:
                rejected.append((p, v))
                continue
            accepted.append(p)
            spki = 0.125 * v + 0.875 * spki
            if len(accepted) >= 2:
                rr_recent.append(accepted[-1] - accepted[-2])
                if len(rr_recent) > 8:
                    rr_recent.pop(0)
        else:
            npki = 0.125 * v + 0.875 * npki
            if accepted:
                rejected.append((p, v))

    if not accepted:
        return np.array([], dtype=int), mwi

    # Refine each detection to the local extremum of the filtered ECG.
    clean = bandpass(x, 1.0, 40.0, fs, order=2)
    win = int(0.06 * fs)
    refined: list[int] = []
    for p in accepted:
        lo, hi = max(0, p - win), min(len(clean), p + win + 1)
        if hi <= lo:
            continue
        seg = clean[lo:hi] - np.median(clean[lo:hi])
        refined.append(lo + int(np.argmax(np.abs(seg))))

    # Enforce a refractory period after refinement (keep the larger deflection).
    refined = sorted(set(refined))
    out: list[int] = []
    for p in refined:
        if out and p - out[-1] < refractory:
            if abs(clean[p]) > abs(clean[out[-1]]):
                out[-1] = p
        else:
            out.append(p)
    return np.array(out, dtype=int), mwi


# --------------------------------------------------------------------------- #
# Reference labels
# --------------------------------------------------------------------------- #
def load_record(rec_id: str) -> dict:
    """Load one MIT-BIH record and its annotations."""
    path = str(DATA_DIR / rec_id)
    rec = wfdb.rdrecord(path)
    ann = wfdb.rdann(path, "atr")

    # Lead II (MLII) when present -- it is the conventional rhythm lead and is
    # the upper channel in 44/48 records. Otherwise fall back to the first lead.
    names = [n.upper() for n in rec.sig_name]
    ch = names.index("MLII") if "MLII" in names else 0
    raw = np.asarray(rec.p_signal[:, ch], dtype=np.float64)

    beat_syms = np.array(list(ann.symbol))
    is_beat = np.array([s in BEAT_SYMBOLS for s in beat_syms])
    ref_samples = np.asarray(ann.sample)[is_beat]
    ref_symbols = beat_syms[is_beat]

    return {
        "rec_id": rec_id,
        "fs": int(rec.fs),
        "raw": raw,
        "lead": rec.sig_name[ch],
        "ref_samples": ref_samples,
        "ref_symbols": ref_symbols,
        "duration_s": len(raw) / rec.fs,
    }


def match_to_reference(detected: np.ndarray, reference: np.ndarray, fs: int = FS, tol_s: float = 0.15):
    """Greedy one-to-one matching of detected peaks to reference beats.

    Returns (matched_ref_index per detected peak or -1, tp, fp, fn).
    """
    tol = int(tol_s * fs)
    used = np.zeros(len(reference), dtype=bool)
    match = np.full(len(detected), -1, dtype=int)
    for i, p in enumerate(detected):
        if reference.size == 0:
            break
        j = int(np.argmin(np.abs(reference - p)))
        if abs(int(reference[j]) - int(p)) <= tol and not used[j]:
            used[j] = True
            match[i] = j
    tp = int((match >= 0).sum())
    fp = int(len(detected) - tp)
    fn = int(len(reference) - tp)
    return match, tp, fp, fn


# --------------------------------------------------------------------------- #
# Beat features
# --------------------------------------------------------------------------- #
@dataclass
class BeatSet:
    rec_id: str
    r_peaks: np.ndarray                    # detected R-peak sample indices
    labels: np.ndarray                     # 1 = ventricular ectopic, 0 = other, -1 = unlabeled
    symbols: list[str]
    features: np.ndarray                   # (n_beats, n_features)
    det_tp: int
    det_fp: int
    det_fn: int
    template: np.ndarray = field(repr=False, default_factory=lambda: np.zeros(0))
    clean: np.ndarray = field(repr=False, default_factory=lambda: np.zeros(0))
    raw: np.ndarray = field(repr=False, default_factory=lambda: np.zeros(0))
    fs: int = FS
    lead: str = ""
    has_reference: bool = False
    duration_s: float = 0.0


def _md(x: np.ndarray) -> float:
    x = x[np.isfinite(x)]
    return float(np.median(x)) if x.size else float("nan")


def _rr_features(r: np.ndarray, fs: int) -> np.ndarray:
    n = len(r)
    rr = np.diff(r) / fs * 1000.0  # ms; rr[i] is the interval ending at beat i+1
    out = np.full((n, len(RR_FEATURES)), np.nan)
    for i in range(n):
        prev = rr[i - 1] if i >= 1 else np.nan
        nxt = rr[i] if i < len(rr) else np.nan
        window = rr[max(0, i - 10): min(len(rr), i + 11)]
        med = _md(window)
        out[i, 0] = prev
        out[i, 1] = nxt
        out[i, 2] = prev / med if med and np.isfinite(prev) else np.nan
        out[i, 3] = nxt / med if med and np.isfinite(nxt) else np.nan
        out[i, 4] = (prev + nxt) / (2 * med) if med and np.isfinite(prev) and np.isfinite(nxt) else np.nan
        out[i, 5] = nxt - prev if np.isfinite(prev) and np.isfinite(nxt) else np.nan
        out[i, 6] = float(np.std(window) / med) if med and window.size > 2 else np.nan
        out[i, 7] = 60000.0 / med if med else np.nan
    return out


def _qrs_width_ms(seg: np.ndarray, fs: int, r_pos: int, frac: float = 0.08,
                  gap_ms: float = 12.0, pre_ms: float = 150.0, post_ms: float = 150.0) -> float:
    """QRS onset-to-offset duration in ms from a smoothed |d/dt| envelope.

    The envelope (10 ms moving average of the rectified derivative) is compared
    with a threshold of `frac` x its 99th percentile, floored at 3x the noise
    median. Small gaps (<= 12 ms) are bridged so a biphasic R-S complex is not
    cut in half at its zero crossing, and the search is bounded to 150 ms either
    side of R so the T wave is not merged into the complex.
    """
    d = np.abs(np.diff(seg)) * fs
    k = max(1, int(0.010 * fs))
    sm = np.convolve(d, np.ones(k) / k, mode="same")
    thr = max(3.0 * float(np.median(sm)), frac * float(np.percentile(sm, 99)))
    above = sm > thr
    if not above.any():
        return float("nan")
    lo_b = max(0, r_pos - int(pre_ms / 1000 * fs))
    hi_b = min(len(above), r_pos + int(post_ms / 1000 * fs))
    idx = np.flatnonzero(above[lo_b:hi_b]) + lo_b
    if idx.size == 0:
        return float("nan")
    start = int(idx[np.argmin(np.abs(idx - r_pos))])
    gap = int(gap_ms / 1000 * fs)
    left = start
    for i in range(start, lo_b - 1, -1):
        if above[i]:
            left = i
        elif left - i > gap:
            break
    right = start
    for i in range(start, hi_b):
        if above[i]:
            right = i
        elif i - right > gap:
            break
    return (right - left) / fs * 1000.0


def extract_features(beat: BeatSet, pre_s: float = 0.28, post_s: float = 0.32) -> np.ndarray:
    fs = beat.fs
    clean = beat.clean
    pre, post = int(pre_s * fs), int(post_s * fs)
    r = beat.r_peaks
    n = len(r)
    feats = np.full((n, len(FEATURE_NAMES)), np.nan)
    feats[:, : len(RR_FEATURES)] = _rr_features(r, fs)

    # Per-record template = median beat. Unsupervised: uses no labels, and the
    # median is dominated by the (majority) sinus morphology of this patient.
    segs = []
    for p in r:
        if p - pre >= 0 and p + post < len(clean):
            s = clean[p - pre: p + post].copy()
            s -= np.median(s[: int(0.05 * fs)])
            m = np.max(np.abs(s))
            if m > 0:
                segs.append(s / m)
    if segs:
        min_len = min(len(s) for s in segs)
        template = np.median(np.stack([s[:min_len] for s in segs]), axis=0)
        template /= max(np.max(np.abs(template)), 1e-9)
        beat.template = template
    else:
        template = np.zeros(int((pre_s + post_s) * fs))
    tpl_len = len(template)

    hf = bandpass(clean, 5.0, 15.0, fs, order=2)
    lf = bandpass(clean, 0.5, 5.0, fs, order=2)
    w = int(0.10 * fs)

    for i, p in enumerate(r):
        if p - pre < 0 or p + post >= len(clean):
            continue
        seg = clean[p - pre: p + post].copy()
        seg -= np.median(seg[: int(0.05 * fs)])
        amp = float(np.max(np.abs(seg)))
        r_pos = pre
        feats[i, 8] = _qrs_width_ms(seg, fs, r_pos)          # qrs_width_ms
        feats[i, 9] = amp                                    # qrs_amp_mv
        feats[i, 10] = float(seg[r_pos])                     # r_amp_mv
        d = np.diff(seg) * fs
        feats[i, 11] = float(np.max(d))                      # max_slope_mvs
        feats[i, 12] = float(np.min(d))                      # min_slope_mvs
        feats[i, 13] = float(np.sum(seg) / fs)               # qrs_area_mvs
        q0, q1 = max(0, p - w), min(len(clean), p + w)
        e_hf = float(np.sum(hf[q0:q1] ** 2))
        e_lf = float(np.sum(lf[q0:q1] ** 2))
        feats[i, 14] = e_hf / (e_lf + 1e-9)                  # hf_lf_energy_ratio
        feats[i, 15] = float(skew(seg))                      # seg_skew
        feats[i, 16] = float(kurtosis(seg))                  # seg_kurtosis
        zc = np.count_nonzero(np.diff(np.signbit(seg - np.median(seg))))
        feats[i, 17] = zc                                    # zero_crossings
        norm = seg / amp if amp > 0 else seg
        l = min(len(norm), tpl_len)
        if l > 5:
            a, b = norm[:l], template[:l]
            a = a - a.mean()
            b = b - b.mean()
            denom = np.linalg.norm(a) * np.linalg.norm(b)
            feats[i, 18] = float(np.dot(a, b) / denom) if denom > 0 else np.nan
            feats[i, 19] = float(np.linalg.norm(norm[:l] - template[:l]))  # template_resid
    return feats


def build_beat_set(raw: np.ndarray, fs: int, ref_samples=None, ref_symbols=None,
                   rec_id: str = "signal", lead: str = "", force_peaks=None) -> BeatSet:
    """Run the pipeline on any single-lead signal, with or without reference labels.

    This is the entry point used by the MIT-BIH loader, the CSV uploader and the
    CLI, so a signal that did not come from the database goes through exactly the
    same filters, detector, features and model as the evaluated records.

    ref_samples/ref_symbols: optional cardiologist annotations. Without them every
    beat is unlabelled (labels == -1) and only predictions are available.
    force_peaks: skip detection and use these R-peak positions (peak-oracle mode).
    """
    raw = np.asarray(raw, dtype=np.float64).ravel()
    fs = int(round(fs))
    clean = preprocess(raw, fs)

    if force_peaks is not None:
        r_peaks = np.asarray(force_peaks, dtype=int)
        _, tp, fp, fn = match_to_reference(r_peaks, np.asarray(force_peaks, dtype=int), fs)
    else:
        r_peaks, _ = detect_r_peaks(raw, fs)

    labels = np.full(len(r_peaks), -1, dtype=int)
    symbols: list[str] = ["?"] * len(r_peaks)
    has_ref = ref_samples is not None and len(ref_samples) > 0
    if has_ref:
        ref_samples = np.asarray(ref_samples, dtype=int)
        match, tp, fp, fn = match_to_reference(r_peaks, ref_samples, fs)
        ref_symbols = [str(s) for s in ref_symbols] if ref_symbols is not None else ["?"] * len(ref_samples)
        for i, j in enumerate(match):
            if j < 0:
                continue
            sym = ref_symbols[j]
            symbols[i] = sym
            if sym in EXCLUDED_SYMBOLS:
                labels[i] = -1
            elif sym in VENTRICULAR_SYMBOLS:
                labels[i] = 1
            else:
                labels[i] = 0
    else:
        tp = fp = fn = 0

    beat = BeatSet(
        rec_id=rec_id,
        r_peaks=r_peaks,
        labels=labels,
        symbols=symbols,
        features=np.zeros((0, len(FEATURE_NAMES))),
        det_tp=tp,
        det_fp=fp,
        det_fn=fn,
        clean=clean,
        raw=raw,
        fs=fs,
        lead=lead,
        has_reference=bool(has_ref),
        duration_s=len(raw) / fs,
    )
    beat.features = extract_features(beat)
    return beat


def process_record(rec_id: str, peaks: str = "detected") -> BeatSet:
    """Full per-record pipeline for one MIT-BIH record.

    peaks="detected" evaluates the end-to-end pipeline on our own QRS detector.
    peaks="reference" uses the annotated R peaks instead, which isolates
    classifier error from detector error ("peak-oracle" decomposition).
    """
    if peaks not in ("detected", "reference"):
        raise ValueError("peaks must be 'detected' or 'reference'")
    rec = load_record(rec_id)
    return build_beat_set(
        rec["raw"],
        rec["fs"],
        ref_samples=rec["ref_samples"],
        ref_symbols=rec["ref_symbols"],
        rec_id=rec_id,
        lead=rec["lead"],
        force_peaks=rec["ref_samples"] if peaks == "reference" else None,
    )


# --------------------------------------------------------------------------- #
# External signals: resampling and CSV import
# --------------------------------------------------------------------------- #
def resample_ecg(x: np.ndarray, fs_in: float, fs_out: int = FS) -> np.ndarray:
    """Polyphase resample to the 360 Hz grid the model was trained on."""
    from math import gcd

    fs_in = int(round(fs_in))
    if fs_in == int(fs_out) or fs_in <= 0:
        return np.asarray(x, dtype=np.float64)
    g = gcd(fs_in, int(fs_out))
    return sps.resample_poly(np.asarray(x, dtype=np.float64), int(fs_out) // g, fs_in // g)


def load_ecg_csv(source, fs_in: float, units: str = "mV", fs_out: int = FS) -> tuple[np.ndarray, int]:
    """Read a single-lead ECG from a CSV/TXT file or file-like object.

    Accepts one column per line, or several columns (a leading time column is
    ignored: the last numeric column is taken as the ECG). Header, comment and
    blank lines are skipped. Returns (signal in mV at fs_out, fs_out).
    """
    if hasattr(source, "read"):
        data = source.read()
        text = data.decode("utf-8", "ignore") if isinstance(data, bytes) else str(data)
    else:
        text = Path(source).read_text(errors="ignore")

    rows: list[list[float]] = []
    for line in text.splitlines():
        line = line.strip().strip(";")
        if not line or line.startswith("#"):
            continue
        parts = [p for p in line.replace(";", ",").replace("\t", ",").split(",") if p.strip()]
        try:
            rows.append([float(p) for p in parts])
        except ValueError:
            continue  # header or non-numeric line
    if not rows:
        raise ValueError("No numeric samples found in the file.")
    width = min(len(r) for r in rows)
    arr = np.array([r[:width] for r in rows], dtype=np.float64)
    x = arr[:, -1]
    x = x[np.isfinite(x)]
    if x.size == 0:
        raise ValueError("The ECG column contains no finite values.")
    if units.lower() in ("uv", "µv", "microvolt"):
        x = x / 1000.0
    x = resample_ecg(x, fs_in, fs_out)
    return x, int(fs_out)


def plot_signal(ax, beat: BeatSet, start_s: float, dur_s: float = 10.0, threshold_mask=None):
    """Plot a window of the record with detected beats marked (for the demo)."""
    fs = beat.fs
    i0, i1 = int(start_s * fs), int(min(len(beat.raw), (start_s + dur_s) * fs))
    t = np.arange(i0, i1) / fs
    ax.plot(t, beat.clean[i0:i1], lw=0.8, color="#2b3a55")
    sel = (beat.r_peaks >= i0) & (beat.r_peaks < i1)
    r = beat.r_peaks[sel]
    lab = beat.labels[sel]
    flags = None if threshold_mask is None else threshold_mask[sel]
    for p, y, f in zip(r, lab, flags if flags is not None else [None] * len(r)):
        if y == 1:
            color, tag = "#c0392b", "reference PVC"
        else:
            color, tag = "#7f8c8d", "reference non-PVC"
        ax.axvline(p / fs, color=color, lw=1.0, alpha=0.8)
        if f:
            ax.plot(p / fs, beat.clean[p], "o", ms=5, mfc="none", mec="#e67e22", mew=1.6)
    ax.set_xlabel("time (s)")
    ax.set_ylabel("ECG (mV)")
    ax.set_xlim(t[0], t[-1])
    return ax
