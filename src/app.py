"""Interactive demo: PVC burden from a single ECG lead.

Run:
    streamlit run src/app.py

Two sources, one pipeline:
  * a held-out MIT-BIH record (with cardiologist reference labels), or
  * your own single-lead ECG uploaded as CSV/TXT (resampled to 360 Hz).

Every number on screen is computed live by src/ecgpipe.py + artifacts/model.joblib.
"""
from __future__ import annotations

import json
from pathlib import Path

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import streamlit as st

from ecgpipe import FEATURE_NAMES, build_beat_set, load_ecg_csv, process_record

ROOT = Path(__file__).resolve().parent.parent
ART, REP, FIG = ROOT / "artifacts", ROOT / "reports", ROOT / "reports" / "figures"

C = {
    "signal": "#22303f",
    "pvc": "#d64545",
    "fp": "#e08a1e",
    "fn": "#8e44ad",
    "normal": "#b6c2cf",
    "accent": "#0f766e",
}
F = {name: i for i, name in enumerate(FEATURE_NAMES)}


class UnusableSignal(ValueError):
    """A readable file that nevertheless cannot be scored."""
st.set_page_config(page_title="PVC Scout", page_icon="🫀", layout="wide")

st.markdown(
    """
<style>
  html, body, [class*="css"] { font-family: Inter, "Segoe UI", system-ui, sans-serif; }
  .block-container { padding-top: 3.6rem; max-width: 1280px; }
  .hero-title { font-size: 27px; font-weight: 700; letter-spacing: -0.02em; color: #1f2933; line-height: 1.1; }
  .hero-sub { color: #5b6b7c; font-size: 13.5px; margin-top: 3px; }
  .pill { display: inline-block; background: #eef6f4; color: #0f766e; border: 1px solid #d5e8e3;
          border-radius: 999px; padding: 3px 10px; font-size: 11.5px; margin: 6px 6px 0 0; }
  .pill-warn { background: #fff6ec; color: #9a5b00; border-color: #f4e0c6; }
  div[data-testid="stMetric"] { background: #fff; border: 1px solid #e6e9ef; border-radius: 12px;
                                padding: 12px 14px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
  div[data-testid="stMetricLabel"] p { font-size: 12px; color: #64748b; font-weight: 500; }
  div[data-testid="stMetricValue"] { font-size: 26px; color: #1f2933; }
  .note { color: #64748b; font-size: 12.5px; }
  .stTabs [data-baseweb="tab-list"] { gap: 6px; }
  .stTabs [data-baseweb="tab"] { padding: 6px 14px; }
  section[data-testid="stSidebar"] { background: #f8fafc; }
</style>
""",
    unsafe_allow_html=True,
)


# --------------------------------------------------------------------------- #
# Resources
# --------------------------------------------------------------------------- #
@st.cache_resource
def load_bundle():
    return joblib.load(ART / "model.joblib")


@st.cache_data
def load_metrics():
    return json.loads((REP / "metrics.json").read_text())


bundle = load_bundle()
M = load_metrics()
THR_DEFAULT = float(bundle["threshold"])
TEST_RECS = M["protocol"]["test_records"]


@st.cache_data(show_spinner=False)
def analyse_record(rec_id: str) -> dict:
    b = process_record(rec_id, peaks="detected")
    prob = bundle["model"].predict_proba(np.asarray(b.features, float))[:, 1]
    return {
        "fs": b.fs, "clean": b.clean, "r_peaks": b.r_peaks, "labels": b.labels,
        "symbols": b.symbols, "prob": prob, "features": b.features,
        "det_tp": b.det_tp, "det_fp": b.det_fp, "det_fn": b.det_fn,
        "duration_s": b.duration_s, "lead": b.lead, "has_ref": True, "name": f"Record {rec_id}",
    }


@st.cache_data(show_spinner=False)
def analyse_upload(payload: bytes, fs_in: int, units: str) -> dict:
    x, fs = load_ecg_csv(payload, fs_in, units=units)
    b = build_beat_set(x, fs, rec_id="upload", lead="uploaded")
    if b.duration_s < 10:
        raise UnusableSignal(f"Signal is only {b.duration_s:.1f} s long; at least 10 s is needed "
                             "for a stable per-record rhythm template.")
    if len(b.r_peaks) == 0:
        raise UnusableSignal("No QRS complexes were detected in this signal, so it cannot be "
                             "scored. Check the sampling rate and that the file holds raw ECG "
                             "amplitudes rather than, say, RR intervals.")
    prob = bundle["model"].predict_proba(np.asarray(b.features, float))[:, 1]
    return {
        "fs": b.fs, "clean": b.clean, "r_peaks": b.r_peaks, "labels": b.labels,
        "symbols": b.symbols, "prob": prob, "features": b.features,
        "duration_s": b.duration_s, "lead": "uploaded", "has_ref": False, "name": "Uploaded signal",
    }


def timeline(t_min: np.ndarray, y: np.ndarray, p: np.ndarray, bin_min: float = 1.0):
    """PVC burden in equal-length bins, reference vs predicted, in percent."""
    if t_min.size == 0:
        return np.array([]), np.array([]), np.array([])
    edges = np.arange(0, float(t_min.max()) + bin_min, bin_min)
    which = np.clip(np.digitize(t_min, edges) - 1, 0, len(edges) - 2)
    xs, ref, pred = [], [], []
    for b in range(len(edges) - 1):
        m = which == b
        if not m.any():
            continue
        xs.append(edges[b])
        ref.append(100.0 * float(y[m].mean()))
        pred.append(100.0 * float(p[m].mean()))
    return np.array(xs), np.array(ref), np.array(pred)


def clean_axes(ax):
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    ax.grid(alpha=0.22, linewidth=0.8)
    ax.tick_params(labelsize=8.5, colors="#475569")
    ax.xaxis.label.set_size(9)
    ax.yaxis.label.set_size(9)


# --------------------------------------------------------------------------- #
# Header
# --------------------------------------------------------------------------- #
st.markdown(
    """
<div style="display:flex;align-items:flex-start;gap:12px">
  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true"
       style="margin-top:2px;flex:none">
    <path d="M12 20.5s-7.5-4.6-7.5-9.7A4.3 4.3 0 0 1 12 8a4.3 4.3 0 0 1 7.5 2.8c0 5.1-7.5 9.7-7.5 9.7z"
          fill="#d64545"/>
    <path d="M2.6 13.1h4l1.5-3.2 2.2 6.2 1.8-4.2 1.3 1.2h7.9" stroke="#0f766e"
          stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
  <div>
    <div class="hero-title">PVC Scout</div>
    <div class="hero-sub">Ventricular ectopic beat detection and PVC-burden estimation from one ECG lead</div>
  </div>
</div>
<div>
  <span class="pill">MIT-BIH · 48 records / 47 patients</span>
  <span class="pill">22 held-out records</span>
  <span class="pill">CPU · ~4 s per 30-min record</span>
  <span class="pill pill-warn">Research prototype — not a medical device</span>
</div>
""",
    unsafe_allow_html=True,
)

# --------------------------------------------------------------------------- #
# Controls
# --------------------------------------------------------------------------- #
with st.sidebar:
    st.markdown("### Signal")
    source = st.radio("Source", ["Held-out MIT-BIH record", "Upload an ECG (CSV)"], index=0,
                      label_visibility="collapsed")
    rec = None
    upload = None
    fs_in, units = 360, "mV"
    if source.startswith("Held-out"):
        rec = st.selectbox("Record", TEST_RECS,
                           index=TEST_RECS.index("200") if "200" in TEST_RECS else 0,
                           help="None of these 22 records were used for training or threshold tuning.")
        st.caption("Record 200 shows ventricular bigeminy; 117 is a fully paced rhythm where the model fails.")
    else:
        upload = st.file_uploader("CSV or TXT, one numeric column per line", type=["csv", "txt"])
        fs_in = st.number_input("Sampling rate (Hz)", 50, 2000, 360, step=1)
        units = st.selectbox("Units", ["mV", "µV"], index=0,
                             help="If your device stores microvolts, choose µV and values are divided by 1000.")
        st.caption("The last numeric column is read as the ECG; a leading time column is ignored. "
                   "Signal is resampled to 360 Hz.")

    st.markdown("### Model")
    thr = st.slider("Decision threshold", 0.001, 0.99, THR_DEFAULT, step=0.001, format="%.4f",
                    help="Defaults to the value tuned on 5 held-out DS1 records. Scores are not "
                         "calibrated probabilities, so this sits far below 0.5 by construction.")
    st.caption("Lower threshold → more beats flagged (higher sensitivity, lower PPV).")

# --------------------------------------------------------------------------- #
# Run
# --------------------------------------------------------------------------- #
if source.startswith("Upload"):
    if upload is None:
        st.info("Upload a single-lead ECG (CSV/TXT) in the sidebar, or switch to a held-out "
                "MIT-BIH record to see the evaluated pipeline.")
        st.stop()
    try:
        d = analyse_upload(upload.getvalue(), int(fs_in), units)
    except UnusableSignal as exc:
        st.error(str(exc))
        st.stop()
    except Exception as exc:  # noqa: BLE001 - surface the reason to the user
        st.error(f"Could not read that file: {exc}")
        st.stop()
else:
    d = analyse_record(rec)

labels, prob, r_peaks, fs = d["labels"], d["prob"], d["r_peaks"], d["fs"]
pred = prob >= thr
eval_mask = (labels >= 0) if d["has_ref"] else np.ones(len(labels), dtype=bool)
y_true = labels[eval_mask] == 1
y_pred = pred[eval_mask]
t_all = r_peaks / fs

tp = int((y_true & y_pred).sum())
fp = int((~y_true & y_pred).sum())
fn = int((y_true & ~y_pred).sum())
se = tp / (tp + fn) if tp + fn else float("nan")
ppv = tp / (tp + fp) if tp + fp else float("nan")
burden_ref = 100.0 * float(y_true.mean()) if d["has_ref"] and y_true.size else float("nan")
burden_pred = 100.0 * float(y_pred.mean()) if y_pred.size else float("nan")

tab_analyse, tab_eval, tab_method = st.tabs(["Analyse", "Evaluation", "Method & limitations"])

# --------------------------------------------------------------------------- #
# Analyse
# --------------------------------------------------------------------------- #
with tab_analyse:
    if not d["has_ref"]:
        st.caption("Uploaded signal: no reference annotations, so only predicted numbers are shown. "
                   "Sensitivity and PPV can only be measured on labelled data.")

    c = st.columns([1.0, 1.2, 1.2, 1.25])
    c[0].metric("Beats analysed", f"{int(eval_mask.sum()):,}")
    c[1].metric("PVC burden · predicted", f"{burden_pred:.1f}%",
                help="Share of detected beats classified as ventricular ectopic")
    if d["has_ref"]:
        c[2].metric("PVC burden · reference", f"{burden_ref:.1f}%",
                    delta=f"{burden_pred - burden_ref:+.1f} pp", delta_color="off",
                    help="Share of beats that MIT-BIH cardiologists labelled V (or E)")
        se_s = "n/a" if np.isnan(se) else f"{se:.2f}"
        ppv_s = "n/a" if np.isnan(ppv) else f"{ppv:.2f}"
        c[3].metric("Sensitivity / PPV", f"{se_s} / {ppv_s}",
                    help="Beat-level, on this record, against the reference labels. 'n/a' means the record "
                         "has no beats of the relevant kind (e.g. no PVCs at all).")
    else:
        c[2].metric("Beats flagged", f"{int(y_pred.sum()):,}")
        c[3].metric("Duration · lead", f"{d['duration_s']/60:.1f} min · {d['lead']}")

    if d["has_ref"]:
        st.caption(
            f"QRS detection on this record: {d['det_tp']:,} beats matched to cardiologist marks, "
            f"{d['det_fn']} missed, {d['det_fp']} extra. Burdens use the beats the detector found "
            f"and labelled, so they isolate classification error from detection error."
        )

    # burden over time -----------------------------------------------------
    xs, ref_series, pred_series = timeline(t_all[eval_mask] / 60.0, y_true, y_pred, bin_min=1.0)
    fig, ax = plt.subplots(figsize=(11, 2.5))
    if xs.size:
        if d["has_ref"]:
            ax.plot(xs, ref_series, color=C["pvc"], lw=1.6, label="reference burden")
        ax.plot(xs, pred_series, color=C["accent"], lw=1.6, label="predicted burden")
        ax.fill_between(xs, 0, pred_series, color=C["accent"], alpha=0.10)
    ax.set_xlabel("time in recording (min)")
    ax.set_ylabel("% of beats")
    ax.set_title("PVC burden per minute", fontsize=9.5, loc="left", color="#1f2933")
    ax.legend(fontsize=7.5, frameon=False, ncol=2, loc="upper left")
    clean_axes(ax)
    fig.tight_layout()
    st.pyplot(fig, use_container_width=True)
    plt.close(fig)

    # ECG strip ------------------------------------------------------------
    st.markdown("#### ECG strip")
    dur = d["duration_s"]
    span = 12.0
    top = max(1, int(dur - span))
    start = st.slider("Window start (s)", 0, top, min(300, top), step=1,
                      label_visibility="collapsed")

    i0, i1 = int(start * fs), int(min(len(d["clean"]), (start + span) * fs))
    tt = np.arange(i0, i1) / fs
    fig, ax = plt.subplots(figsize=(11, 3.0))
    ax.plot(tt, d["clean"][i0:i1], lw=0.85, color=C["signal"], zorder=2)
    sel = np.flatnonzero((r_peaks >= i0) & (r_peaks < i1))
    seen = set()
    for i in sel:
        p = r_peaks[i]
        if d["has_ref"]:
            if labels[i] == 1 and pred[i]:
                color, mark = C["pvc"], "PVC (true positive)"
            elif labels[i] == 1:
                color, mark = C["fn"], "missed PVC"
            elif pred[i] and labels[i] >= 0:
                color, mark = C["fp"], "false alarm"
            else:
                color, mark = C["normal"], "normal"
        else:
            color, mark = (C["pvc"], "flagged PVC") if pred[i] else (C["normal"], "normal")
        ax.axvline(p / fs, color=color, lw=0.9, alpha=0.9, zorder=1,
                   label=None if mark in seen else mark)
        seen.add(mark)
        if mark != "normal":
            ax.annotate(mark.split(" ")[0].upper() if mark != "PVC (true positive)" else "PVC",
                        (p / fs, d["clean"][p]), fontsize=6.8, color=color,
                        xytext=(2, 5), textcoords="offset points", zorder=3)
    ax.set_xlim(tt[0], tt[-1])
    ax.set_xlabel("time (s)")
    ax.set_ylabel("ECG (mV)")
    ax.legend(fontsize=7.5, frameon=False, loc="upper right", ncol=4)
    clean_axes(ax)
    fig.tight_layout()
    st.pyplot(fig, use_container_width=True)
    plt.close(fig)

    # flagged beats --------------------------------------------------------
    st.markdown("#### Flagged beats")
    idx = np.flatnonzero(pred & eval_mask)
    if idx.size == 0:
        st.info("No beat in this signal crossed the threshold.")
    else:
        rows = []
        for i in idx[:500]:
            rows.append({
                "time (s)": round(float(r_peaks[i] / fs), 2),
                "probability": round(float(prob[i]), 3),
                "reference": d["symbols"][i] if d["has_ref"] else "—",
                "RR prev (ms)": round(float(d["features"][i, F["rr_prev_ms"]]), 0)
                if np.isfinite(d["features"][i, F["rr_prev_ms"]]) else None,
                "RR / median": round(float(d["features"][i, F["rr_ratio_prev"]]), 2)
                if np.isfinite(d["features"][i, F["rr_ratio_prev"]]) else None,
                "QRS width (ms)": round(float(d["features"][i, F["qrs_width_ms"]]), 0)
                if np.isfinite(d["features"][i, F["qrs_width_ms"]]) else None,
            })
        table = pd.DataFrame(rows)
        st.dataframe(table, hide_index=True, height=230, use_container_width=True)
        st.download_button("Download flagged beats (CSV)", table.to_csv(index=False).encode(),
                           file_name=f"pvc_scout_flagged_{rec or 'upload'}.csv", mime="text/csv")
        if idx.size > 500:
            st.caption(f"Showing the first 500 of {idx.size:,} flagged beats; the download has the same 500.")

    with st.expander("Record facts"):
        st.markdown(
            f"- Signal: **{d['lead']}**, {fs} Hz, {d['duration_s']/60:.1f} min, "
            f"{len(r_peaks):,} detected beats\n"
            f"- Model: histogram gradient boosting, {len(bundle['features'])} features, "
            f"threshold **{thr:.4f}**\n"
            f"- Feature set: RR timing + QRS morphology + similarity to this patient's median beat"
        )

# --------------------------------------------------------------------------- #
# Evaluation
# --------------------------------------------------------------------------- #
with tab_eval:
    st.markdown("#### Held-out results — DS2, 22 patients never used for training or thresholding")
    comp = pd.read_csv(REP / "model_comparison.csv")
    disp = comp.rename(columns={
        "model": "Model", "n_features": "Features", "threshold": "Threshold",
        "val_f1": "Val F1", "test_sensitivity": "Sensitivity", "test_ppv": "PPV",
        "test_f1": "F1", "test_specificity": "Specificity", "burden_mae_pp": "Burden MAE (pp)"})
    st.dataframe(disp, hide_index=True, use_container_width=True)
    st.caption(
        f"{M['counts']['test_beats']:,} test beats, {M['counts']['test_pvc']:,} ventricular ectopic "
        f"({M['test_prevalence_pct']:.1f}% prevalence). Thresholds tuned on 5 held-out DS1 records only."
    )

    left, right = st.columns(2)
    left.image(str(FIG / "model_comparison.png"), use_container_width=True,
               caption="Model comparison on held-out patients")
    right.image(str(FIG / "burden_scatter.png"), use_container_width=True,
                caption="Per-record PVC burden, predicted vs reference")

    g = M["models"]["gbdt_all"]
    c1, c2, c3 = st.columns(3)
    c1.metric("Sensitivity", f"{g['test']['sensitivity']:.3f}",
              help=f"95% CI {g['test_ci95']['sensitivity'][0]:.3f}–{g['test_ci95']['sensitivity'][1]:.3f}")
    c2.metric("PPV", f"{g['test']['ppv']:.3f}",
              help=f"95% CI {g['test_ci95']['ppv'][0]:.3f}–{g['test_ci95']['ppv'][1]:.3f}")
    c3.metric("Burden MAE", f"{g['burden_mae_pp']:.2f} pp",
              help=f"95% CI {g['test_ci95']['burden_mae'][0]:.2f}–{g['test_ci95']['burden_mae'][1]:.2f}")

    o = M["peak_oracle"]["gbdt_all"]["test"]
    n2 = M["sensitivity_no_202"]
    st.markdown(
        f"**Error decomposition.** Given annotated R peaks instead of our detector, the same model "
        f"reaches sensitivity {o['sensitivity']:.3f} / PPV {o['ppv']:.3f} (vs "
        f"{g['test']['sensitivity']:.3f} / {g['test']['ppv']:.3f} end to end), so part of the error is "
        f"peak detection and the rest is classification.\n\n"
        f"**Leakage check.** Record 202 is the same subject as training record 201; excluding it from "
        f"the test set gives sensitivity {n2['sensitivity']:.3f} / PPV {n2['ppv']:.3f}."
    )

    st.markdown("#### Where it fails")
    pr = pd.read_csv(REP / "per_record_test.csv")
    pr["ref %"] = pr.burden_ref_pct.round(1)
    pr["pred %"] = pr.burden_pred_pct.round(1)
    pr["error (pp)"] = pr.burden_err_pp.round(1)
    worst = pr.reindex(pr.burden_err_pp.abs().sort_values(ascending=False).index).head(5)
    st.dataframe(worst[["record", "n_beats", "pvc_ref", "pvc_pred", "ref %", "pred %", "error (pp)"]],
                 hide_index=True, use_container_width=True)
    st.caption("Record 117 is fully paced: predicted 15% burden on a record the cardiologists scored at 0%. "
               "Paced and multiform beats look ventricular; this version has no paced-beat class and no "
               "refuse-to-score path.")
    st.image(str(FIG / "example_strip.png"), use_container_width=True,
             caption="Held-out record 200 (bigeminy) with true positives marked")

# --------------------------------------------------------------------------- #
# Method
# --------------------------------------------------------------------------- #
with tab_method:
    st.markdown(
        """
#### Pipeline

1. **Preprocess** — 60 Hz notch + 0.5–40 Hz zero-phase band-pass (SciPy SOS filtering).
2. **Detect QRS** — Pan–Tompkins-style: 5–15 Hz band, derivative, squaring, 150 ms integration,
   adaptive SPKI/NPKI thresholds, search-back, refractory period, refinement to the local extremum.
3. **Describe each beat** — 20 features: RR timing (prematurity ratio, compensatory-pause ratio,
   local RR variability, rate) and morphology (QRS width from a smoothed derivative envelope,
   amplitude, slopes, area, 5–15 Hz / 0.5–5 Hz energy ratio, skewness, kurtosis, zero crossings,
   correlation with the patient's own median beat).
4. **Classify** — histogram gradient boosting; the threshold is tuned once on 5 held-out records
   from the training half.
        """
    )
    det = M["qrs_detection"]["pooled"]
    st.markdown(
        f"QRS detector over all 48 records / {det['beats']:,} beats: sensitivity "
        f"{det['sensitivity']:.4f}, PPV {det['ppv']:.4f}. Worst PPV: records 207 (0.83), 208 (0.87), "
        f"108 (0.88) — heavy artifact or pacing."
    )
    st.markdown(
        """
#### Who this helps, who it could harm

**Helps.** A Holter reading service could triage by predicted burden and review flagged minutes
instead of whole recordings; a clinic with a single-lead device and no cardiologist gets a
quantified PVC burden instead of "there are some extra beats".

**Could harm.** False negatives hide a high burden in the patient who most needs follow-up; false
positives cause anxiety, extra visits and possibly unnecessary antiarrhythmic therapy. The dangerous
failure is the paced-rhythm case above. Output is a research estimate, must be reviewed by a
clinician, and must never be used to start, stop or change treatment. Not a diagnostic device; no
regulatory clearance.

#### Attribution

MIT-BIH Arrhythmia Database v1.0.0, PhysioNet (Moody & Mark, 2001), ODC-BY 1.0 — data and the
cardiologist reference labels. Pan & Tompkins (1985) QRS detection algorithm, re-implemented here.
de Chazal et al. (2004) inter-patient DS1/DS2 split. NumPy, SciPy, scikit-learn, wfdb, pandas,
Matplotlib, Streamlit, joblib. Code drafted with an AI coding assistant and reviewed by the author;
all numbers are produced by the scripts in this repository.
        """
    )
    st.caption("Reported metrics, per-record CSVs and figures live in reports/. Rebuild with "
               "`python src/train_eval.py`.")
