"""Fail if README.md stops agreeing with what artifacts/ produces.

The models are re-fitted from artifacts/beats_detected.npz and
artifacts/beats_reference.npz, the result is compared with the committed
reports/metrics.json, and every number the README quotes is checked against the
recomputed value. CI runs this on every push, so a model, feature or threshold
change that is not reflected in the report fails the build instead of shipping.

    python src/check_readme_metrics.py
"""
from __future__ import annotations

import json
import re
import sys

from train_eval import ROOT, evaluate, load, per_record_table

README = ROOT / "README.md"
METRICS = ROOT / "reports" / "metrics.json"
# Digits that start a number, not the "1" inside "F1" or "V1".
NUM = r"(?<![A-Za-z0-9])\d+(?:,\d{3})*(?:\.\d+)?"

VIS = 1e-12


def tokens(text: str) -> list[str]:
    return re.findall(NUM, text)


def matches(token: str, expected: float) -> bool:
    """Compare using the precision the README chose to print."""
    got = float(token.replace(",", ""))
    decimals = len(token.partition(".")[2])
    return abs(round(float(expected), decimals) - got) < 1e-9


def differences(a, b, path=""):
    """Every leaf where the committed metrics and the recomputation disagree."""
    if isinstance(a, dict) and isinstance(b, dict):
        out = []
        for key in sorted(set(a) | set(b)):
            if key not in a or key not in b:
                out.append(f"{path}{key}: only on one side")
            else:
                out += differences(a[key], b[key], f"{path}{key}.")
        return out
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return [f"{path}: {len(a)} entries vs {len(b)}"]
        out = []
        for i, (x, y) in enumerate(zip(a, b)):
            out += differences(x, y, f"{path}{i}.")
        return out
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return [] if abs(a - b) <= VIS else [f"{path.rstrip('.')}: committed {a}, recomputed {b}"]
    return [] if a == b else [f"{path.rstrip('.')}: committed {a!r}, recomputed {b!r}"]


class Checks:
    def __init__(self, readme: str):
        self.readme = readme
        self.failures: list[str] = []
        self.checked = 0

    def expect(self, label: str, pattern: str, expected: list[float]) -> None:
        match = re.search(pattern, self.readme, re.M | re.S)
        if not match:
            self.failures.append(f"{label}: the sentence/row is gone from README.md")
            return
        groups = [g for g in match.groups() if g]
        found = tokens(" ".join(groups) if groups else match.group(0))
        if len(found) != len(expected):
            self.failures.append(
                f"{label}: README has {len(found)} numbers ({', '.join(found)}), "
                f"the artefacts imply {len(expected)}")
            return
        for token, value in zip(found, expected):
            self.checked += 1
            if not matches(token, value):
                self.failures.append(f"{label}: README says {token}, artefacts give {value:.4f}")


def main() -> int:
    readme = README.read_text(encoding="utf-8")
    ev = evaluate(load("detected"), load("reference"))
    summary, models = ev["summary"], ev["models"]
    per_record = per_record_table(*ev["primary"]).set_index("record")
    committed = json.loads(METRICS.read_text(encoding="utf-8"))

    failures = [f"reports/metrics.json: {d}" for d in differences(committed, summary)]

    def row(name):
        m = models[name]
        return [m["test"]["sensitivity"], m["test"]["ppv"], m["test"]["f1"], m["burden_mae_pp"]]

    gbdt, lr_all = models["gbdt_all"], models["logreg_all"]
    lr_rr, no_tpl = models["logreg_rr"], models["gbdt_no_template"]
    ci = gbdt["test_ci95"]
    det = summary["qrs_detection"]["pooled"]
    worst = {str(r["record"]): r for r in summary["qrs_detection"]["worst_ppv_records"]}
    counts = summary["counts"]

    checks = Checks(readme)

    # Two summary tables quote the same primary numbers.
    checks.expect("summary table: gbdt_all", r"^\| \*\*gbdt_all\*\* \(20 features\) \|([^\n]*)", row("gbdt_all"))
    checks.expect("summary table: logreg_all", r"^\| logreg_all \(20 features\) \|([^\n]*)", row("logreg_all"))

    checks.expect("results: gbdt_all", r"^\| \*\*gbdt_all\*\* \| 20 \(timing \+ morphology\) \|([^\n]*)", row("gbdt_all"))
    checks.expect("results: logreg_all", r"^\| logreg_all \| 20 \|([^\n]*)", row("logreg_all"))
    checks.expect("results: gbdt_no_template", r"^\| gbdt_no_template \(ablation\) \| 18, minus template similarity \|([^\n]*)", row("gbdt_no_template"))
    checks.expect("results: prematurity_rule", r"^\| prematurity_rule \(clinical heuristic\) \| RR shortening only \|([^\n]*)", row("prematurity_rule"))
    checks.expect("results: logreg_rr", r"^\| logreg_rr \| 8 timing only \|([^\n]*)", row("logreg_rr"))
    checks.expect("results: qrs_width_rule", r"^\| qrs_width_rule \(clinical criterion\) \| QRS width only \|([^\n]*)", row("qrs_width_rule"))

    checks.expect(
        "95% CIs",
        r"95% CIs for `gbdt_all`: ([\s\S]*?burden MAE [\d.]+–[\d.]+ pp)",
        ci["sensitivity"] + ci["ppv"] + ci["f1"] + ci["burden_mae"],
    )
    checks.expect(
        "detector quality",
        r"over all (\d+) records:\s+sensitivity \*\*([\d.]+)\*\*, PPV \*\*([\d.]+)\*\* on ([\d,]+) beats",
        [det["records"], det["sensitivity"], det["ppv"], det["beats"]],
    )
    checks.expect("detector misses", r"Detector edge cases\.\*\* ([\d.]+)% of beats are missed",
                  [100 * (1 - det["sensitivity"])])
    checks.expect(
        "worst records",
        r"Worst records: (\d+) \(PPV ([\d.]+)\),\s*(\d+) \(([\d.]+)\), (\d+) \(([\d.]+)\)",
        [207, worst["207"]["ppv"], 208, worst["208"]["ppv"], 108, worst["108"]["ppv"]],
    )
    checks.expect(
        "error decomposition",
        r"annotated R peaks instead of\s+our detections gives PPV ([\d.]+) vs ([\d.]+) \(sensitivity ([\d.]+) vs ([\d.]+)\)",
        [summary["peak_oracle"]["gbdt_all"]["test"]["ppv"], gbdt["test"]["ppv"],
         summary["peak_oracle"]["gbdt_all"]["test"]["sensitivity"], gbdt["test"]["sensitivity"]],
    )
    checks.expect(
        "leakage check",
        r"Dropping record (\d+) \(same subject as training record (\d+)\): sensitivity\s*([\d.]+), PPV ([\d.]+)",
        [202, 201, summary["sensitivity_no_202"]["sensitivity"], summary["sensitivity_no_202"]["ppv"]],
    )
    checks.expect(
        "split table: test row",
        r"^\| \*\*Test \(scored once\)\*\* \| 22 DS2 records \|([^\n]*)",
        [counts["test_beats"], counts["test_pvc"], summary["test_prevalence_pct"]],
    )
    checks.expect(
        "false positives in the failure analysis",
        r"The ([\d,]+) false-positive beats",
        [gbdt["test"]["fp"]],
    )
    for record in ("117", "105", "222"):
        checks.expect(
            f"failure table: record {record}",
            rf"^\| {record} \|([^\n]*)",
            [per_record.loc[record, "burden_ref_pct"], per_record.loc[record, "burden_pred_pct"]],
        )
    checks.expect(
        "morphology vs timing-only",
        r"timing-only logistic regression \(([\d.]+) → ([\d.]+)\)",
        [lr_rr["test"]["f1"], gbdt["test"]["f1"]],
    )
    checks.expect(
        "template features vs no-template",
        r"template features add ([\d.]+) F1 over the same model without them \(([\d.]+) → ([\d.]+)\)",
        [gbdt["test"]["f1"] - no_tpl["test"]["f1"], no_tpl["test"]["f1"], gbdt["test"]["f1"]],
    )

    failures += checks.failures
    if failures:
        print("README.md no longer matches artifacts/:\n")
        for line in failures:
            print(f"  - {line}")
        print("\nRecompute the report with `python src/train_eval.py`, update README.md "
              "from reports/metrics.json, then run this check again.")
        return 1

    print(f"OK: {checks.checked} numbers in README.md match the models re-fitted "
          f"from artifacts/, and reports/metrics.json is unchanged.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
