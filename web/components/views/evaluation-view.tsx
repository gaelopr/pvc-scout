"use client";

import { useRouter } from "next/navigation";
import { useAnalysis } from "../app/analysis-provider";
import { AlertIcon, ArrowRightIcon, DownloadIcon, InfoIcon } from "../ui/icons";
import { PageHeader } from "../ui/page-header";
import { Badge, Button, Card, CardHead, Hint, Skeleton } from "../ui/primitives";
import { useToast } from "../ui/toast";
import { num, pct, signed } from "@/lib/format";

export function EvaluationView() {
  const router = useRouter();
  const { metrics, bootError, runRecord } = useAnalysis();
  const { toast } = useToast();

  const exportMetrics = () => {
    if (!metrics) return;
    const blob = new Blob([JSON.stringify(metrics, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pvc_scout_metrics.json";
    link.click();
    URL.revokeObjectURL(url);
    toast("Metrics exported", { description: "pvc_scout_metrics.json", tone: "success" });
  };

  if (!metrics) {
    return (
      <>
        <PageHeader
          eyebrow="Evaluation"
          title="Held-out results"
          description="22 patients the model never saw, scored once."
        />
        {bootError ? (
          <Card className="border-pvc/30 bg-pvc-soft/40">
            <div className="flex items-start gap-3 p-4">
              <AlertIcon size={17} className="mt-0.5 text-pvc" />
              <div>
                <p className="text-[13px] font-semibold text-ink">Metrics are unavailable</p>
                <p className="mt-0.5 text-[12.5px] text-ink-2">{bootError}</p>
              </div>
            </div>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className="h-[104px] rounded-[14px]" />
              ))}
            </div>
            <Skeleton className="h-[280px] rounded-[14px]" />
          </div>
        )}
      </>
    );
  }

  const ci = metrics.gbdt.ci95;
  const ciText = (key: string, digits = 3) => {
    const range = ci[key];
    return range ? `${num(range[0], digits)}–${num(range[1], digits)}` : "n/a";
  };

  return (
    <>
      <PageHeader
        eyebrow="Evaluation"
        title="Held-out results, stated plainly"
        description="Inter-patient split: 17 training records, 5 validation records for threshold tuning, and 22 DS2 records scored once. No test number fed a decision."
        meta={
          <>
            <Badge tone="accent">
              {metrics.counts.test_beats.toLocaleString()} test beats
            </Badge>
            <Badge>{metrics.counts.test_pvc.toLocaleString()} PVCs</Badge>
            <Badge>{metrics.prevalencePct.toFixed(2)}% prevalence</Badge>
            <Badge>threshold {metrics.threshold.toFixed(4)}</Badge>
          </>
        }
        actions={
          <Button size="sm" variant="secondary" icon={<DownloadIcon size={14} />} onClick={exportMetrics}>
            Export metrics
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          {
            label: "Sensitivity",
            value: num(metrics.gbdt.test.sensitivity, 3),
            note: `95% CI ${ciText("sensitivity")}`,
            hint: "Of all ventricular beats, the share the model found.",
          },
          {
            label: "PPV",
            value: num(metrics.gbdt.test.ppv, 3),
            note: `95% CI ${ciText("ppv")}`,
            hint: "Of the beats the model flagged, the share that really were ventricular.",
          },
          {
            label: "Burden MAE",
            value: `${num(metrics.gbdt.burdenMaePp, 2)} pp`,
            note: `95% CI ${ciText("burden_mae", 2)} pp`,
            hint: "Mean absolute error of per-record PVC burden, in percentage points.",
          },
        ].map((stat) => (
          <Card key={stat.label} className="px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium tracking-[0.06em] text-muted uppercase">
                {stat.label}
              </span>
              <Hint label={stat.hint} />
            </div>
            <p className="tnum mt-1.5 font-mono text-[24px] leading-none font-semibold text-ink">
              {stat.value}
            </p>
            <p className="mt-1.5 text-[11.5px] text-muted">{stat.note}</p>
          </Card>
        ))}
      </div>

      <Card className="mt-5 min-w-0">
        <CardHead
          title="Model comparison"
          hint="Same features, same validation set for every row — the clinical rules are tuned, not strawmen."
        />
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-[12.5px]">
            <thead className="bg-canvas text-[10.5px] tracking-[0.06em] text-muted uppercase">
              <tr>
                <th className="px-5 py-2 font-medium">Model</th>
                <th className="px-3 py-2 text-right font-medium">Features</th>
                <th className="px-3 py-2 text-right font-medium">Sensitivity</th>
                <th className="px-3 py-2 text-right font-medium">PPV</th>
                <th className="px-3 py-2 font-medium">F1</th>
                <th className="px-5 py-2 text-right font-medium">Burden MAE</th>
              </tr>
            </thead>
            <tbody>
              {metrics.comparison.map((row) => {
                const best = row.model === "gbdt_all";
                return (
                  <tr
                    key={row.model}
                    className={`border-t border-line/70 ${best ? "bg-accent-soft/50" : ""}`}
                  >
                    <td className="px-5 py-2">
                      <span
                        className={
                          best ? "font-semibold text-ink" : "text-ink-2"
                        }
                      >
                        {row.model.replace(/_/g, " ")}
                      </span>
                      {best ? (
                        <Badge tone="accent" className="ml-2">
                          shipped
                        </Badge>
                      ) : null}
                    </td>
                    <td className="tnum px-3 py-2 text-right text-ink-2">{row.nFeatures}</td>
                    <td className="tnum px-3 py-2 text-right">{row.sensitivity.toFixed(3)}</td>
                    <td className="tnum px-3 py-2 text-right">{row.ppv.toFixed(3)}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-canvas">
                          <div
                            className={`h-full rounded-full ${best ? "bg-accent" : "bg-line-strong"}`}
                            style={{ width: `${Math.max(row.f1 * 100, 2)}%` }}
                          />
                        </div>
                        <span className="tnum font-mono text-[11.5px]">{row.f1.toFixed(3)}</span>
                      </div>
                    </td>
                    <td className="tnum px-5 py-2 text-right">{row.burdenMaePp.toFixed(2)} pp</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHead title="Where the error comes from" hint="Detector vs classifier, separated." />
          <div className="space-y-3 px-5 py-4 text-[12.5px] leading-relaxed text-ink-2">
            <p>
              <span className="font-semibold text-ink">Peak-oracle check.</span> Given annotated R
              peaks instead of our detector, the same model reaches{" "}
              <span className="font-mono">{num(metrics.oracle.sensitivity, 3)}</span> sensitivity /{" "}
              <span className="font-mono">{num(metrics.oracle.ppv, 3)}</span> PPV, against{" "}
              <span className="font-mono">{num(metrics.gbdt.test.sensitivity, 3)}</span> /{" "}
              <span className="font-mono">{num(metrics.gbdt.test.ppv, 3)}</span> end to end. About a
              third of remaining false positives come from detection, not classification.
            </p>
            <p>
              <span className="font-semibold text-ink">Leakage check.</span> Record 202 is the same
              subject as training record 201. Dropping it from the test set gives{" "}
              <span className="font-mono">{num(metrics.no202.sensitivity, 3)}</span> /{" "}
              <span className="font-mono">{num(metrics.no202.ppv, 3)}</span>.
            </p>
            <p>
              <span className="font-semibold text-ink">Detector.</span>{" "}
              <span className="font-mono">{num(metrics.qrs.sensitivity, 4)}</span> sensitivity /{" "}
              <span className="font-mono">{num(metrics.qrs.ppv, 4)}</span> PPV over{" "}
              {metrics.qrs.beats.toLocaleString()} annotated beats.
            </p>
          </div>
        </Card>

        <Card>
          <CardHead title="Five worst records" hint="The failure is concentrated — and it is the dangerous one." />
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead className="bg-canvas text-[10.5px] tracking-[0.06em] text-muted uppercase">
              <tr>
                <th className="px-5 py-2 font-medium">Record</th>
                <th className="px-3 py-2 text-right font-medium">Reference</th>
                <th className="px-3 py-2 text-right font-medium">Predicted</th>
                <th className="px-5 py-2 text-right font-medium">Error</th>
              </tr>
            </thead>
            <tbody>
              {metrics.worst.map((row) => (
                <tr
                  key={row.record}
                  onClick={() => {
                    void runRecord(row.record);
                    router.push(`/analyse?record=${row.record}`);
                  }}
                  className="group cursor-pointer border-t border-line/70 transition hover:bg-raised"
                >
                  <td className="px-5 py-2 font-mono text-[12px]">
                    {row.record}
                    <ArrowRightIcon
                      size={12}
                      className="ml-1 inline text-accent opacity-0 transition group-hover:opacity-100"
                    />
                  </td>
                  <td className="tnum px-3 py-2 text-right">{pct(row.burdenRefPct)}</td>
                  <td className="tnum px-3 py-2 text-right font-semibold text-pvc">
                    {pct(row.burdenPredPct)}
                  </td>
                  <td className="tnum px-5 py-2 text-right">{signed(row.burdenErrPp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-[11.5px] leading-relaxed text-muted">
            Record 117 changes beat morphology mid-record: the ungated model reads 15% on a 0%
            record, and the runtime gate withholds that number. Click any row to inspect it.
          </p>
        </Card>
      </div>

      <p className="mt-5 flex items-start gap-2 px-1 text-[11.5px] leading-relaxed text-muted">
        <InfoIcon size={14} className="mt-0.5 shrink-0" />
        Figures regenerate with{" "}
        <span className="font-mono">python src/train_eval.py</span>; confidence intervals are 2,000
        bootstrap resamples over records, not beats, and thresholds are tuned on five held-out DS1
        records only.
      </p>
    </>
  );
}
