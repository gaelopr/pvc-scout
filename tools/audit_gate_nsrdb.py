"""Measure the morphology-shift gate's false-alarm rate on normal sinus rhythm.

The gate was chosen while looking at record 117 of MIT-BIH, and the audit in
``tools/audit_gate.py`` covers the same 48 records, all of which contain
arrhythmia. Neither says what the gate does to a recording that has nothing
wrong with it. This script answers that: it runs the real pipeline and
``reliability.assess`` over the MIT-BIH Normal Sinus Rhythm Database (NSRDB,
PhysioNet, 18 subjects, no arrhythmia annotation at all) and counts how many
recordings the gate refuses.

The unit is a 30-minute window, because that is the length of a MIT-BIH record
and the gate is defined over minutes of one record. NSRDB records are ~24 hour
Holters, so four windows per subject are taken at 0, 6, 12 and 18 hours: that
keeps the comparison like for like, covers night and day, and still gives 72
trials over all 18 subjects instead of 18.

    python tools/audit_gate_nsrdb.py            # downloads NSRDB once (~630 MB)

Writes ``reports/gate_nsrdb.json``. NSRDB is not committed: it lives in
``data/nsrdb`` (gitignored) and is fetched on demand.
"""
from __future__ import annotations

import json
import shutil
import sys
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

from api import service  # noqa: E402
from api.reliability import IDX, assess, signal_quality  # noqa: E402
from ecgpipe import FS, build_beat_set, resample_ecg  # noqa: E402

import wfdb  # noqa: E402
from scipy.stats import binomtest  # noqa: E402

BASE = "https://physionet.org/files/nsrdb/1.0.0/"
DATA = ROOT / "data" / "nsrdb"
OUT = ROOT / "reports" / "gate_nsrdb.json"
WINDOW_S = 1800  # 30 min, the length of one MIT-BIH record
OFFSETS_H = (0, 6, 12, 18)  # spread over the ~24 h Holter, night and day


def records() -> list[str]:
    with urllib.request.urlopen(BASE + "RECORDS", timeout=60) as response:
        return [line.strip() for line in response.read().decode().split() if line.strip()]


def fetch(name: str) -> None:
    """One file from PhysioNet; skips it when the local copy is already complete."""
    target = DATA / name
    with urllib.request.urlopen(BASE + name, timeout=120) as response:
        length = int(response.headers.get("Content-Length", 0))
        if target.exists() and target.stat().st_size == length:
            return
        print(f"downloading {name} ({length / 1e6:.0f} MB)", flush=True)
        tmp = target.with_suffix(target.suffix + ".part")
        with tmp.open("wb") as handle:
            shutil.copyfileobj(response, handle)
        tmp.replace(target)


def download(ids: list[str]) -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    for record in ids:
        for ext in ("hea", "dat", "atr"):
            fetch(f"{record}.{ext}")


def window_annotations(record: str, start_s: float, window_s: float, fs_in: int) -> tuple[float, int]:
    """Return (fraction of the window ECG1 is marked noisy, isolated-artifact count)."""
    try:
        ann = wfdb.rdann(str(DATA / record), "atr")
    except Exception:
        return float("nan"), 0
    s0 = int(start_s * fs_in)
    s1 = int((start_s + window_s) * fs_in)
    tildes = [(s, int(st)) for s, st, sym in zip(ann.sample, ann.subtype, ann.symbol) if sym == "~"]
    # prepend a sentinel at s0 if needed: find the tilde that opens the interval covering s0
    # Build list of (start, end, subtype) intervals clipped to [s0, s1).
    noisy = 0
    # determine opening index
    open_idx = 0
    for i, (s, _) in enumerate(tildes):
        if s <= s0:
            open_idx = i
        else:
            break
    # walk
    i = open_idx
    cur_s, cur_st = tildes[i]
    while True:
        # next tilde
        nxt = tildes[i + 1] if i + 1 < len(tildes) else None
        end = nxt[0] if nxt else s1
        a = max(cur_s, s0)
        b = min(end, s1)
        if b > a and (cur_st & 1):
            noisy += b - a
        if end >= s1:
            break
        i += 1
        if i >= len(tildes):
            break
        cur_s, cur_st = tildes[i]
    total = s1 - s0
    noisy_pct = 100.0 * noisy / total if total else float("nan")
    arts = sum(1 for s, sym in zip(ann.sample, ann.symbol) if sym == "|" and s0 <= s < s1)
    return round(noisy_pct, 1), int(arts)


def main() -> None:
    ids = records()
    download(ids)
    bundle = service.bundle()
    model, threshold = bundle["model"], service.default_threshold()
    print(f"{len(ids)} NSRDB records, threshold {threshold:.5f}", flush=True)

    rows = []
    for record in ids:
        header = wfdb.rdheader(str(DATA / record))
        fs_in, duration_s = int(header.fs), header.sig_len / header.fs
        lead = header.sig_name[0]
        for offset_h in OFFSETS_H:
            start_s = offset_h * 3600
            if start_s + WINDOW_S > duration_s:
                continue
            rec = wfdb.rdrecord(
                str(DATA / record),
                sampfrom=start_s * fs_in,
                sampto=(start_s + WINDOW_S) * fs_in,
                channels=[0],
            )
            window = resample_ecg(np.asarray(rec.p_signal)[:, 0], fs_in, FS)
            beats = build_beat_set(window, FS, rec_id=record, lead=lead)
            probability = model.predict_proba(np.asarray(beats.features, float))[:, 1]
            result = assess(beats, probability, threshold)
            quality = signal_quality(window, FS, beats.r_peaks)
            noisy_pct, n_artifacts = window_annotations(record, start_s, WINDOW_S, fs_in)
            live = [gate for gate in result["gates"] if gate["id"] == "template_shift"]
            blocked = any(gate["severity"] == "block" for gate in live)
            rows.append({
                "record": record,
                "startMinute": int(start_s // 60),
                "lead": lead,
                "nBeats": int(len(beats.r_peaks)),
                "burdenPredPct": round(100.0 * float(np.mean(probability >= threshold)), 2),
                "qrsAmpMedianMv": round(float(np.nanmedian(beats.features[:, IDX["qrs_amp_mv"]])), 2),
                "rrLocalCvMedian": round(float(np.nanmedian(beats.features[:, IDX["rr_local_cv"]])), 3),
                "quality": quality["metrics"],
                "nsrdbNoisyPct": noisy_pct,
                "nsrdbIsolatedArtifacts": n_artifacts,
                "templateShift": result["templateShift"],
                "blocked": blocked,
                # A shift that was seen but did not clear the disparity rule.
                "warned": bool(live) and not blocked,
            })
            print(
                f"{record} +{offset_h:>2} h: {len(beats.r_peaks)} beats, "
                f"burden {rows[-1]['burdenPredPct']:>5.2f} %, "
                f"blocked={blocked} warned={rows[-1]['warned']}",
                flush=True,
            )

    n = len(rows)
    k = sum(row["blocked"] for row in rows)
    warned = sum(row["warned"] for row in rows)
    ci = binomtest(k, n).proportion_ci(confidence_level=0.95, method="exact")
    clean = n - k
    ci_clean = binomtest(0, clean).proportion_ci(confidence_level=0.95, method="exact")
    hit_records = sorted({row["record"] for row in rows if row["blocked"]})
    kept = [row["burdenPredPct"] for row in rows if not row["blocked"]]
    payload = {
        "source": "MIT-BIH Normal Sinus Rhythm Database, PhysioNet (nsrdb 1.0.0), channel 0",
        "unit": f"{WINDOW_S // 60}-minute window (one MIT-BIH record length) at hourly offsets {OFFSETS_H}",
        "records": len(ids),
        "windows": n,
        "blocked": k,
        "blockedPct": round(100.0 * k / n, 2),
        "ci95Exact": [round(100.0 * ci.low, 2), round(100.0 * ci.high, 2)],
        "cleanWindows": clean,
        "cleanCi95Upper": round(100.0 * ci_clean.high, 2),
        "warned": warned,
        "warnedPct": round(100.0 * warned / n, 2),
        "keptBurdenMedianPct": round(float(np.median(kept)), 2),
        "keptBurdenP95Pct": round(float(np.percentile(kept, 95)), 2),
        "keptBurdenMaxPct": round(float(np.max(kept)), 2),
        "recordsWithBlockedWindow": hit_records,
        "rows": rows,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
    print(
        f"\n{k}/{n} windows blocked ({payload['blockedPct']} %, 95 % CI "
        f"{payload['ci95Exact'][0]}-{payload['ci95Exact'][1]} %), "
        f"{warned}/{n} warned; records touched: {hit_records or 'none'}",
        flush=True,
    )


if __name__ == "__main__":
    main()
