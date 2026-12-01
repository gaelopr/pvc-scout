import type { Metrics } from "@/lib/types";
import { Card, CardHead, Metric, num } from "./ui";

function prettyModel(name: string): string {
  return name.replace(/_/g, " ");
}

export default function Evaluation({ metrics }: { metrics: Metrics }) {
  const gbdt = metrics.gbdt;
  const ci = gbdt.ci95;

  const ciText = (key: string, digits = 3) => {
    const range = ci[key];
    return range ? `${num(range[0], digits)}–${num(range[1], digits)}` : "n/a";
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric
          label="Sensitivity"
          value={num(gbdt.test.sensitivity, 3)}
          sub={`95% CI ${ciText("sensitivity")}`}
          tone="accent"
        />
        <Metric label="PPV" value={num(gbdt.test.ppv, 3)} sub={`95% CI ${ciText("ppv")}`} />
        <Metric
          label="Burden MAE"
          value={`${num(gbdt.burdenMaePp, 2)} pp`}
          sub={`95% CI ${ciText("burden_mae", 2)} pp`}
        />
      </div>

      <Card>
        <CardHead
          title="Held-out DS2 — 22 patients never used for training or thresholding"
          hint={`${metrics.counts.test_beats.toLocaleString()} beats, ${metrics.counts.test_pvc.toLocaleString()} ventricular ectopic (${metrics.prevalencePct.toFixed(2)}%). Thresholds tuned on 5 held-out DS1 records only.`}
        />
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead className="bg-canvas text-[11px] tracking-wide text-muted uppercase">
              <tr>
                <th className="px-5 py-2 font-medium">Model</th>
                <th className="px-3 py-2 text-right font-medium">Features</th>
                <th className="px-3 py-2 text-right font-medium">Sensitivity</th>
                <th className="px-3 py-2 text-right font-medium">PPV</th>
                <th className="px-3 py-2 text-right font-medium">F1</th>
                <th className="px-5 py-2 text-right font-medium">Burden MAE</th>
              </tr>
            </thead>
            <tbody>
              {metrics.comparison.map((row) => {
                const best = row.model === "gbdt_all";
                return (
                  <tr
                    key={row.model}
                    className={`border-t border-line/70 ${best ? "bg-mint-soft/70" : ""}`}
                  >
                    <td className="px-5 py-2">
                      <span className={best ? "font-semibold text-ink" : "text-ink-2"}>
                        {prettyModel(row.model)}
                      </span>
                    </td>
                    <td className="tnum px-3 py-2 text-right text-ink-2">{row.nFeatures}</td>
                    <td className="tnum px-3 py-2 text-right">{row.sensitivity.toFixed(3)}</td>
                    <td className="tnum px-3 py-2 text-right">{row.ppv.toFixed(3)}</td>
                    <td className="tnum px-3 py-2 text-right">{row.f1.toFixed(3)}</td>
                    <td className="tnum px-5 py-2 text-right">{row.burdenMaePp.toFixed(2)} pp</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-[12px] leading-relaxed text-muted">
          Rows are sorted as produced by <span className="font-mono">src/train_eval.py</span>. The
          clinical rules and the timing-only models are tuned on the same validation set, so the
          comparison is not a strawman.
        </p>
      </Card>

      <Card>
        <CardHead title="Where the error comes from" hint="Two checks that separate detector error from classifier error." />
        <div className="space-y-3 px-5 py-4 text-[13px] leading-relaxed text-ink-2">
          <p>
            <span className="font-semibold text-ink">Error decomposition.</span> Given annotated R
            peaks instead of our detector, the same model reaches sensitivity{" "}
            <span className="tnum font-mono">{num(metrics.oracle.sensitivity, 3)}</span> / PPV{" "}
            <span className="tnum font-mono">{num(metrics.oracle.ppv, 3)}</span> (versus{" "}
            <span className="tnum font-mono">{num(gbdt.test.sensitivity, 3)}</span> /{" "}
            <span className="tnum font-mono">{num(gbdt.test.ppv, 3)}</span> end to end). Roughly a
            third of the remaining false positives come from peak detection, not classification.
          </p>
          <p>
            <span className="font-semibold text-ink">Leakage check.</span> Record 202 is the same
            subject as training record 201. Excluding it from the test set gives sensitivity{" "}
            <span className="tnum font-mono">{num(metrics.no202.sensitivity, 3)}</span> / PPV{" "}
            <span className="tnum font-mono">{num(metrics.no202.ppv, 3)}</span> — the result does not
            depend on that pair.
          </p>
          <p>
            <span className="font-semibold text-ink">Detection is measured too.</span> The
            Pan–Tompkins-style QRS detector scores sensitivity{" "}
            <span className="tnum font-mono">{num(metrics.qrs.sensitivity, 4)}</span> / PPV{" "}
            <span className="tnum font-mono">{num(metrics.qrs.ppv, 4)}</span> over{" "}
            {metrics.qrs.beats.toLocaleString()} beats in all 48 records.
          </p>
        </div>
      </Card>

      <Card>
        <CardHead
          title="Five worst records by burden error"
          hint="The failure mode is concentrated, and it is the dangerous one."
        />
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead className="bg-canvas text-[11px] tracking-wide text-muted uppercase">
              <tr>
                <th className="px-5 py-2 font-medium">Record</th>
                <th className="px-3 py-2 text-right font-medium">Beats</th>
                <th className="px-3 py-2 text-right font-medium">Reference PVCs</th>
                <th className="px-3 py-2 text-right font-medium">Flagged</th>
                <th className="px-3 py-2 text-right font-medium">Ref burden</th>
                <th className="px-3 py-2 text-right font-medium">Predicted</th>
                <th className="px-5 py-2 text-right font-medium">Error</th>
              </tr>
            </thead>
            <tbody>
              {metrics.worst.map((row) => (
                <tr key={row.record} className="border-t border-line/70">
                  <td className="px-5 py-2 font-mono text-[12px]">{row.record}</td>
                  <td className="tnum px-3 py-2 text-right text-ink-2">
                    {row.nBeats.toLocaleString()}
                  </td>
                  <td className="tnum px-3 py-2 text-right text-ink-2">{row.pvcRef}</td>
                  <td className="tnum px-3 py-2 text-right text-ink-2">{row.pvcPred}</td>
                  <td className="tnum px-3 py-2 text-right">{row.burdenRefPct.toFixed(1)}%</td>
                  <td className="tnum px-3 py-2 text-right font-semibold text-pvc">
                    {row.burdenPredPct.toFixed(1)}%
                  </td>
                  <td className="tnum px-5 py-2 text-right">{row.burdenErrPp.toFixed(1)} pp</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-[12px] leading-relaxed text-muted">
          Record 117 is fully paced: the model invents 15% burden on a record the cardiologists
          scored at 0%. Paced and multiform beats look ventricular, and this version has no paced
          class and no refuse-to-score path. Small numbers of false positives also appear on seven
          zero-PVC records, so a zero is not evidence of a zero.
        </p>
      </Card>
    </div>
  );
}
