import { clock, num, pct, plural, signed } from "./format";
import type { Analysis } from "./types";

/**
 * One analysis as a Markdown report, for pasting into notes or a handover.
 * Every figure is copied from the run payload, so the report cannot drift from
 * what the screen showed.
 */
export function analysisMarkdown(analysis: Analysis, generatedAt = new Date()): string {
  const lines: string[] = [];
  const push = (...rows: string[]) => lines.push(...rows);

  push(
    `# PVC Scout — ${analysis.label}`,
    "",
    `Generated ${generatedAt.toISOString()} · model \`gbdt\` (20 features) · threshold ${analysis.threshold.toFixed(4)}`,
    "",
    "## Result",
    "",
    "| metric | value |",
    "| --- | --- |",
    `| Source | ${analysis.source === "upload" ? "uploaded signal" : `MIT-BIH record ${analysis.record}`} |`,
    `| Lead / sampling rate | ${analysis.lead} · ${analysis.fs} Hz |`,
    `| Duration | ${clock(analysis.durationS)} |`,
    `| Beats analysed | ${analysis.nBeats.toLocaleString()} |`,
    `| Beats detected | ${analysis.beatsDetected.toLocaleString()} |`,
    `| PVC burden · predicted | ${pct(analysis.burdenPredPct)} |`,
    `| PVC burden · reference | ${analysis.burdenRefPct === null ? "not available (no annotations)" : pct(analysis.burdenRefPct)} |`,
    `| Burden error vs reference | ${analysis.burdenRefPct === null ? "—" : `${signed((analysis.burdenPredPct ?? 0) - analysis.burdenRefPct)} pp`} |`,
    `| Beats over threshold | ${analysis.beatsFlagged.toLocaleString()} |`,
    `| Sensitivity | ${analysis.sensitivity === null ? "not measurable" : num(analysis.sensitivity, 3)} |`,
    `| PPV | ${analysis.ppv === null ? "not measurable" : num(analysis.ppv, 3)} |`,
    "",
  );

  if (analysis.detection) {
    push(
      "## Detection",
      "",
      `QRS detection matched ${analysis.detection.tp.toLocaleString()} cardiologist marks, missed ${analysis.detection.fn} and added ${analysis.detection.fp}. Burden is computed on detected, annotated beats so classification error is reported separately from detection error.`,
      "",
    );
  }

  if (analysis.timeline.length > 0) {
    const peak = analysis.timeline.reduce((best, point) =>
      point.pred > best.pred ? point : best,
    );
    const mean = analysis.timeline.reduce((sum, point) => sum + point.pred, 0) / analysis.timeline.length;
    push(
      "## Burden over time",
      "",
      `Mean predicted burden ${mean.toFixed(1)}% across ${plural(analysis.timeline.length, "minute")} with beats. Highest minute: minute ${peak.t} at ${peak.pred.toFixed(1)}%${peak.ref === null ? "" : ` (reference ${peak.ref.toFixed(1)}%)`}.`,
      "",
    );
  }

  const top = analysis.flagged.slice().sort((a, b) => b.p - a.p).slice(0, 10);
  if (top.length > 0) {
    push(
      "## Highest-scoring flagged beats",
      "",
      "| time (s) | score | reference | RR ratio | QRS (ms) |",
      "| --- | --- | --- | --- | --- |",
      ...top.map(
        (beat) =>
          `| ${beat.t.toFixed(2)} | ${beat.p.toFixed(3)} | ${beat.ref ?? "—"} | ${
            beat.rrRatio === null ? "—" : beat.rrRatio.toFixed(2)
          } | ${beat.qrsMs === null ? "—" : beat.qrsMs.toFixed(0)} |`,
      ),
      "",
    );
  }

  push(
    "## Limitations",
    "",
    "- Research prototype, not a medical device. Outputs are estimates for review, not a diagnosis.",
    "- Validated on MIT-BIH Arrhythmia (MLII lead, 360 Hz, 22 held-out patients). Performance on other leads, rhythms and populations is unknown.",
    "- Paced rhythms are the documented failure mode: record 117 is fully paced and shows ~15% predicted burden against a 0% reference.",
    "- The threshold was tuned on the DS1 validation split. Moving it on these records is descriptive, not model selection.",
    "",
    "Figures come from `reports/` and the inference service; source and method are in the repository.",
    "",
  );

  return lines.join("\n");
}

export function downloadText(filename: string, text: string, type = "text/markdown;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
