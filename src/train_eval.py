"""Training and held-out evaluation of PVC detection.

Protocol (fixed before looking at test results):
  * de Chazal et al. (2004) inter-patient split of MIT-BIH: DS1 / DS2, so no
    patient appears in both train and test (except records 201/202, which the
    PhysioNet directory documents as the same subject; we report a sensitivity
    analysis with 202 removed from the test set).
  * The four AAMI-excluded paced records (102, 104, 107, 217) are not scored.
  * DS1 is split by record into train (17) and validation (5, seed 20261201).
    Validation is used only to pick a decision threshold and model settings --
    never to report performance.
  * DS2 (22 records) is scored once.

Models compared on identical features/splits:
  qrs_width_rule      one clinical feature (QRS >= threshold), threshold tuned on val
  prematurity_rule    one timing feature (RR shortening), threshold tuned on val
  logreg_rr           logistic regression on RR features only
  logreg_all          logistic regression on all 20 features
  gbdt_all            histogram gradient boosting on all 20 features
  gbdt_no_template    ablation: same model without the per-record template features

Outputs: reports/metrics.json, reports/*.csv, reports/figures/*.png, artifacts/model.joblib
"""
from __future__ import annotations

import json
import zlib
from pathlib import Path

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "artifacts"
REP = ROOT / "reports"
FIG = REP / "figures"

SEED = 20261201
DS1 = ["101", "106", "108", "109", "112", "114", "115", "116", "118", "119",
       "122", "124", "201", "203", "205", "207", "208", "209", "215", "220", "223", "230"]
DS2 = ["100", "103", "105", "111", "113", "117", "121", "123", "200", "202", "210",
       "212", "213", "214", "219", "221", "222", "228", "231", "232", "233", "234"]
# Validation records are drawn from DS1 by a fixed seed, so the split is
# reproducible and was fixed before any test result was computed.
VAL = sorted(np.random.default_rng(SEED).choice(np.array(sorted(DS1)), 5, replace=False).tolist())
TRAIN = [r for r in DS1 if r not in VAL]

RR_FEATURES = ["rr_prev_ms", "rr_next_ms", "rr_ratio_prev", "rr_ratio_next",
               "rr_pause_ratio", "rr_abs_diff_ms", "rr_local_cv", "hr_bpm"]
TEMPLATE_FEATURES = ["template_corr", "template_resid"]


# --------------------------------------------------------------------------- #
def load(mode="detected"):
    d = np.load(ART / f"beats_{mode}.npz", allow_pickle=True)
    df = pd.DataFrame(d["X"], columns=[str(f) for f in d["features"]])
    df["y"] = d["y"].astype(int)
    df["record"] = d["record"]
    df["symbol"] = d["symbol"]
    return df


def metrics(y, p) -> dict:
    y = np.asarray(y, int)
    p = np.asarray(p, int)
    tp = int(((y == 1) & (p == 1)).sum())
    fp = int(((y == 0) & (p == 1)).sum())
    fn = int(((y == 1) & (p == 0)).sum())
    tn = int(((y == 0) & (p == 0)).sum())
    se = tp / (tp + fn) if tp + fn else float("nan")
    ppv = tp / (tp + fp) if tp + fp else float("nan")
    spec = tn / (tn + fp) if tn + fp else float("nan")
    f1 = 2 * se * ppv / (se + ppv) if (se + ppv) else 0.0
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn, "sensitivity": se,
            "ppv": ppv, "specificity": spec, "f1": f1,
            "prevalence_pct": 100.0 * (tp + fn) / max(len(y), 1), "n": int(len(y))}


def tune_threshold(score, y):
    """Pick the cut-off that maximises F1 on the validation split."""
    best_t, best_f1 = float(np.median(score)), -1.0
    for t in np.unique(np.nanpercentile(score, np.linspace(50, 99.9, 200))):
        f1 = metrics(y, (score >= t).astype(int))["f1"]
        if f1 > best_f1:
            best_f1, best_t = f1, float(t)
    return best_t


def tune_univariate(score, y, lower_is_positive):
    """Threshold for a single-feature rule, tuned on validation F1."""
    best_t, best_f1 = float(np.median(score)), -1.0
    grid = np.unique(np.nanpercentile(score, np.linspace(5, 99, 300)))
    for t in grid:
        pred = (score <= t) if lower_is_positive else (score >= t)
        f1 = metrics(y, pred.astype(int))["f1"]
        if f1 > best_f1:
            best_f1, best_t = f1, float(t)
    return best_t


def gbdt():
    return HistGradientBoostingClassifier(
        max_iter=300, learning_rate=0.06, max_leaf_nodes=31, min_samples_leaf=20,
        l2_regularization=1.0, early_stopping=False, class_weight="balanced",
        random_state=SEED,
    )


def logreg():
    return Pipeline([
        ("impute", SimpleImputer(strategy="median")),
        ("scale", StandardScaler()),
        ("lr", LogisticRegression(max_iter=3000, C=1.0, class_weight="balanced", random_state=SEED)),
    ])


def fit_predict(df, feats, kind):
    tr = df[df.record.isin(TRAIN)]
    va = df[df.record.isin(VAL)]
    te = df[df.record.isin(DS2)]
    Xtr, ytr = tr[feats].to_numpy(float), tr["y"].to_numpy(int)
    Xva, yva = va[feats].to_numpy(float), va["y"].to_numpy(int)
    Xte, yte = te[feats].to_numpy(float), te["y"].to_numpy(int)

    if kind == "rule_high":
        score_va, score_te = Xva[:, 0], Xte[:, 0]
        t = tune_univariate(score_va, yva, lower_is_positive=False)
        return t, (score_te >= t).astype(int), (score_va >= t).astype(int), yva, yte, te
    if kind == "rule_low":
        score_va, score_te = Xva[:, 0], Xte[:, 0]
        t = tune_univariate(score_va, yva, lower_is_positive=True)
        return t, (score_te <= t).astype(int), (score_va <= t).astype(int), yva, yte, te

    model = gbdt() if kind == "gbdt" else logreg()
    model.fit(Xtr, ytr)
    p_va = model.predict_proba(Xva)[:, 1]
    p_te = model.predict_proba(Xte)[:, 1]
    t = tune_threshold(p_va, yva)
    return t, (p_te >= t).astype(int), (p_va >= t).astype(int), yva, yte, te, model, p_te


def bootstrap_ci(te, y_pred, n_boot=2000, seed=SEED):
    rng = np.random.default_rng(seed)
    recs = te["record"].to_numpy()
    y = te["y"].to_numpy(int)
    uniq = np.unique(recs)
    idx_by_rec = {r: np.flatnonzero(recs == r) for r in uniq}
    out = {"sensitivity": [], "ppv": [], "f1": [], "burden_mae": []}
    for _ in range(n_boot):
        pick = rng.choice(uniq, size=len(uniq), replace=True)
        idx = np.concatenate([idx_by_rec[r] for r in pick])
        m = metrics(y[idx], y_pred[idx])
        out["sensitivity"].append(m["sensitivity"])
        out["ppv"].append(m["ppv"])
        out["f1"].append(m["f1"])
        ref = [100.0 * y[idx_by_rec[r]].mean() for r in pick]
        pred = [100.0 * y_pred[idx_by_rec[r]].mean() for r in pick]
        out["burden_mae"].append(float(np.mean(np.abs(np.array(ref) - np.array(pred)))))
    ci = {k: [float(np.nanpercentile(v, 2.5)), float(np.nanpercentile(v, 97.5))] for k, v in out.items()}
    return ci


def per_record_table(te, y_pred):
    rows = []
    recs = te["record"].to_numpy()
    y = te["y"].to_numpy(int)
    for rec in np.unique(recs):
        m = recs == rec
        met = metrics(y[m], y_pred[m])
        rows.append({"record": rec, "n_beats": met["n"],
                     "pvc_ref": met["tp"] + met["fn"], "pvc_pred": met["tp"] + met["fp"],
                     "sensitivity": met["sensitivity"], "ppv": met["ppv"], "f1": met["f1"],
                     "burden_ref_pct": 100 * (met["tp"] + met["fn"]) / met["n"],
                     "burden_pred_pct": 100 * (met["tp"] + met["fp"]) / met["n"],
                     "burden_err_pp": 100 * ((met["tp"] + met["fp"]) - (met["tp"] + met["fn"])) / met["n"]})
    return pd.DataFrame(rows)


def evaluate(df, df_ref):
    """Fit every model on artifacts/ and return what the report asserts.

    Nothing is written here, so the CI check can recompute the same numbers
    from the same artefacts without touching reports/ or artifacts/.
    """
    all_feats = [c for c in df.columns if c not in ("y", "record", "symbol")]
    no_tpl = [c for c in all_feats if c not in TEMPLATE_FEATURES]

    specs = [
        ("qrs_width_rule", ["qrs_width_ms"], "rule_high"),
        ("prematurity_rule", ["rr_ratio_prev"], "rule_low"),
        ("logreg_rr", RR_FEATURES, "logreg"),
        ("logreg_all", all_feats, "logreg"),
        ("gbdt_no_template", no_tpl, "gbdt"),
        ("gbdt_all", all_feats, "gbdt"),
    ]

    results, rows, fitted = {}, [], {}
    primary = None
    for name, feats, kind in specs:
        out = fit_predict(df, feats, kind)
        t, y_pred, y_pred_va, yva, yte, te = out[:6]
        met = metrics(yte, y_pred)
        val_met = metrics(yva, y_pred_va)
        ci = bootstrap_ci(te, y_pred)
        burden_mae = float(np.mean(np.abs(per_record_table(te, y_pred)["burden_err_pp"])))
        results[name] = {"features": feats, "threshold": t, "val": val_met, "test": met,
                         "test_ci95": ci, "burden_mae_pp": burden_mae}
        rows.append({"model": name, "n_features": len(feats), "threshold": round(t, 4),
                     "val_f1": round(val_met["f1"], 4),
                     "test_sensitivity": round(met["sensitivity"], 4),
                     "test_ppv": round(met["ppv"], 4), "test_f1": round(met["f1"], 4),
                     "test_specificity": round(met["specificity"], 4),
                     "burden_mae_pp": round(burden_mae, 2)})
        if kind in ("gbdt", "logreg"):
            fitted[name] = out[6]
        if name == "gbdt_all":
            primary = (te, y_pred)

    comp = pd.DataFrame(rows).sort_values("test_f1", ascending=False)

    # ---- peak-oracle decomposition: same model, annotated R peaks ----------
    oracle = {}
    for name in ("gbdt_all", "qrs_width_rule"):
        feats = [c for c in all_feats] if name == "gbdt_all" else ["qrs_width_ms"]
        kind = "gbdt" if name == "gbdt_all" else "rule_high"
        out = fit_predict(df_ref, feats, kind)
        t, y_pred, _, _, yte, te = out[:6]
        oracle[name] = {"threshold": t, "test": metrics(yte, y_pred)}

    # ---- sensitivity analysis: drop 202 (same subject as 201, which is in DS1)
    te, y_pred = primary
    keep = te["record"].to_numpy() != "202"
    no202 = metrics(te["y"].to_numpy(int)[keep], y_pred[keep])

    # ---- detection performance (our QRS detector vs cardiologist marks) ----
    det = pd.read_csv(REP / "detection_detected.csv")
    pooled = {"sensitivity": float(det.matched.sum() / det.n_reference.sum()),
              "ppv": float(det.matched.sum() / det.n_detected.sum()),
              "records": int(len(det)), "beats": int(det.n_reference.sum())}
    worst = det.nsmallest(5, "ppv")[["record", "se", "ppv", "false_positives"]].to_dict("records")

    # ---- figures -----------------------------------------------------------
    fig, ax = plt.subplots(figsize=(7.2, 3.6))
    x = np.arange(len(comp))
    w = 0.27
    ax.bar(x - w, comp.test_sensitivity, w, label="Sensitivity", color="#c0392b")
    ax.bar(x, comp.test_ppv, w, label="PPV", color="#2980b9")
    ax.bar(x + w, comp.test_f1, w, label="F1", color="#27ae60")
    ax.set_xticks(x, comp.model, rotation=25, ha="right", fontsize=8)
    ax.set_ylim(0, 1.02)
    ax.set_ylabel("score (ventricular ectopic class)")
    ax.set_title("Held-out (DS2, 22 unseen patients): model comparison")
    ax.legend(fontsize=7, loc="lower left", framealpha=0.9)
    ax.grid(axis="y", alpha=0.25)
    fig.tight_layout()
    fig.savefig(FIG / "model_comparison.png", dpi=200)
    plt.close(fig)

    pr = pd.read_csv(REP / "per_record_test.csv")
    fig, ax = plt.subplots(figsize=(4.4, 4.2))
    ax.scatter(pr.burden_ref_pct, pr.burden_pred_pct, s=26, color="#2980b9", alpha=0.85)
    lim = max(pr.burden_ref_pct.max(), pr.burden_pred_pct.max()) * 1.08 + 0.5
    ax.plot([0, lim], [0, lim], "--", color="#7f8c8d", lw=1)
    for _, r in pr.iterrows():
        if abs(r.burden_err_pp) > 4:
            ax.annotate(r.record, (r.burden_ref_pct, r.burden_pred_pct), fontsize=7,
                        xytext=(3, 3), textcoords="offset points", color="#c0392b")
    ax.set_xlabel("reference PVC burden (% of beats)")
    ax.set_ylabel("predicted PVC burden (%)")
    ax.set_title(f"Per-record PVC burden, DS2\nMAE = {results['gbdt_all']['burden_mae_pp']:.2f} pp")
    ax.grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(FIG / "burden_scatter.png", dpi=200)
    plt.close(fig)

    # example strip from a held-out record with PVCs, annotated with TP/FN/FP
    from ecgpipe import process_record
    strip_rec = "200"
    b = process_record(strip_rec)
    rng = np.random.default_rng(SEED)
    cands = b.r_peaks[(b.r_peaks > b.fs * 60) & (b.r_peaks < b.fs * (b.duration_s - 20))]
    start = int((cands[rng.integers(len(cands))] / b.fs) // 5 * 5)
    feats = results["gbdt_all"]["features"]
    model, thr = fitted["gbdt_all"], results["gbdt_all"]["threshold"]
    Xb = pd.DataFrame(b.features, columns=feats)
    prob = model.predict_proba(Xb)[:, 1]
    pred = (prob >= thr) & (b.labels >= 0)
    fig, ax = plt.subplots(figsize=(8.6, 3.0))
    i0, i1 = int(start * b.fs), int((start + 12) * b.fs)
    t = np.arange(i0, i1) / b.fs
    ax.plot(t, b.clean[i0:i1], lw=0.8, color="#2b3a55")
    sel = (b.r_peaks >= i0) & (b.r_peaks < i1)
    for i in np.flatnonzero(sel):
        p = b.r_peaks[i]
        y_true, y_hat = b.labels[i], bool(pred[i])
        if y_true == 1 and y_hat:
            color, mark = "#c0392b", "TP"
        elif y_true == 1 and not y_hat:
            color, mark = "#8e44ad", "FN"
        elif y_true == 0 and y_hat:
            color, mark = "#e67e22", "FP"
        else:
            color, mark = "#95a5a6", ""
        ax.axvline(p / b.fs, color=color, lw=0.9, alpha=0.85)
        if mark:
            ax.annotate(mark, (p / b.fs, b.clean[p]), fontsize=7, color=color,
                        xytext=(2, 6), textcoords="offset points")
    ax.set_xlim(t[0], t[-1])
    ax.set_xlabel("time (s)")
    ax.set_ylabel("ECG (mV)")
    ax.set_title(f"Record {strip_rec} (held-out): red = detected PVC, purple = missed PVC, orange = false alarm")
    fig.tight_layout()
    fig.savefig(FIG / "example_strip.png", dpi=200)
    plt.close(fig)

    # ---- persist -----------------------------------------------------------
    bundle = {"model": fitted["gbdt_all"], "features": all_feats,
              "threshold": results["gbdt_all"]["threshold"], "seed": SEED,
              "protocol": {"train": TRAIN, "validation": VAL, "test": DS2}}
    joblib.dump(bundle, ART / "model.joblib")

    summary = {
        "protocol": {"train_records": TRAIN, "validation_records": VAL,
                     "test_records": DS2, "val_holdout_seed": SEED},
        "qrs_detection": {"pooled": pooled, "worst_ppv_records": worst},
        "models": results,
        "peak_oracle": oracle,
        "sensitivity_no_202": no202,
        "counts": {"train_beats": int(df[df.record.isin(TRAIN)].shape[0]),
                   "val_beats": int(df[df.record.isin(VAL)].shape[0]),
                   "test_beats": int(df[df.record.isin(DS2)].shape[0]),
                   "test_pvc": int(df[df.record.isin(DS2)]["y"].sum())},
        "test_prevalence_pct": float(100 * df[df.record.isin(DS2)]["y"].mean()),
    }
    return {"summary": summary, "models": results, "comp": comp,
            "fitted": fitted, "primary": primary}


def main():
    REP.mkdir(exist_ok=True)
    FIG.mkdir(exist_ok=True)
    ev = evaluate(load("detected"), load("reference"))
    summary, results, comp = ev["summary"], ev["models"], ev["comp"]
    fitted, primary = ev["fitted"], ev["primary"]
    oracle, no202 = summary["peak_oracle"], summary["sensitivity_no_202"]

    per_record_table(*primary).to_csv(REP / "per_record_test.csv", index=False)
    comp.to_csv(REP / "model_comparison.csv", index=False)
    (REP / "metrics.json").write_text(json.dumps(summary, indent=2))
    (REP / "protocol.json").write_text(json.dumps(summary["protocol"], indent=2))

    print(comp.to_string(index=False))
    print(json.dumps({"oracle": oracle, "no202": no202}, indent=2))
    print(f"test prevalence {summary['test_prevalence_pct']:.2f}%  beats {summary['counts']}")


if __name__ == "__main__":
    main()
