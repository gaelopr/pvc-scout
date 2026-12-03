"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertIcon, ArrowRightIcon, DownloadIcon, InfoIcon, RefreshIcon } from "../ui/icons";
import { PageHeader } from "../ui/page-header";
import { Button, Card, CardHead, Hint, Segmented, Skeleton } from "../ui/primitives";
import { num, pct, signed } from "@/lib/format";
import type { CohortResult, CohortRow } from "@/lib/types";

const LOG_MIN = 0.001;
const LOG_MAX = 0.5;

const toPosition = (threshold: number) =>
  Math.min(
    100,
    Math.max(
      0,
      ((Math.log10(Math.max(threshold, LOG_MIN)) - Math.log10(LOG_MIN)) /
        (Math.log10(LOG_MAX) - Math.log10(LOG_MIN))) *
        100,
    ),
  );

const fromPosition = (position: number) =>
  Math.round(LOG_MIN * Math.pow(LOG_MAX / LOG_MIN, position / 100) * 10_000) / 10_000;

type SortKey = "record" | "burdenErrPp" | "sensitivity" | "ppv";
type Filter = "all" | "pvc" | "zero";

function CurveChart({
  curve,
  threshold,
  shipped,
}: {
  curve: CohortResult["curve"];
  threshold: number;
  shipped: number;
}) {
  const W = 720;
  const H = 240;
  const pad = { left: 36, right: 14, top: 14, bottom: 28 };
  const x = (value: number) =>
    pad.left +
    ((Math.log10(value) - Math.log10(LOG_MIN)) / (Math.log10(LOG_MAX) - Math.log10(LOG_MIN))) *
      (W - pad.left - pad.right);
  const y = (value: number) => pad.top + (1 - value) * (H - pad.top - pad.bottom);
  const path = (key: "sensitivity" | "ppv" | "f1") =>
    curve.map((point) => `${x(point.threshold).toFixed(1)},${y(point[key]).toFixed(1)}`).join(" ");

  const markerX = x(threshold);
  const shippedX = x(shipped);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-[230px] w-full"
      role="img"
      aria-label="Sensitivity, PPV and F1 against the decision threshold on the held-out records"
    >
      {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
        <g key={tick}>
          <line
            x1={pad.left}
            x2={W - pad.right}
            y1={y(tick)}
            y2={y(tick)}
            style={{ stroke: "var(--color-line, #e5e7eb)" }}
            strokeWidth={1}
          />
          <text
            x={pad.left - 6}
            y={y(tick) + 3}
            textAnchor="end"
            className="fill-current text-[10px] text-faint"
          >
            {tick.toFixed(2)}
          </text>
        </g>
      ))}

      {shippedX > pad.left && shippedX < W - pad.right ? (
        <line
          x1={shippedX}
          x2={shippedX}
          y1={pad.top}
          y2={H - pad.bottom}
          className="stroke-current text-faint"
          strokeWidth={1}
          strokeDasharray="4 4"
        />
      ) : null}
      <line
        x1={markerX}
        x2={markerX}
        y1={pad.top}
        y2={H - pad.bottom}
        className="stroke-current text-accent"
        strokeWidth={1.5}
      />

      <polyline
        points={path("sensitivity")}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        className="text-accent"
      />
      <polyline
        points={path("ppv")}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        className="text-amber"
      />
      <polyline
        points={path("f1")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeDasharray="5 4"
        className="text-muted"
      />

      {curve.map((point) => (
        <circle
          key={point.threshold}
          cx={x(point.threshold)}
          cy={y(point.sensitivity)}
          r={2.5}
          fill="currentColor"
          className="text-accent"
        />
      ))}

      {[LOG_MIN, 0.005, 0.01, 0.02, 0.05, 0.1, 0.5].map((tick) => (
        <text
          key={tick}
          x={x(tick)}
          y={H - pad.bottom + 14}
          textAnchor="middle"
          className="fill-current text-[10px] text-faint"
        >
          {tick < 0.01 ? tick.toFixed(3) : tick.toFixed(tick < 0.1 ? 3 : 2)}
        </text>
      ))}
      <text
        x={(pad.left + W - pad.right) / 2}
        y={H - 2}
        textAnchor="middle"
        className="fill-current text-[10px] text-muted"
      >
        decision threshold (log scale)
      </text>
    </svg>
  );
}

function Stat({
  label,
  value,
  sub,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  hint?: string;
  tone?: "default" | "accent" | "danger";
}) {
  const valueTone = tone === "accent" ? "text-accent" : tone === "danger" ? "text-pvc" : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-medium tracking-[0.06em] text-muted uppercase">
          {label}
        </span>
        {hint ? <Hint label={hint} /> : null}
      </div>
      <div className={`tnum mt-1.5 font-mono text-[23px] leading-none font-semibold ${valueTone}`}>
        {value}
      </div>
      {sub ? <div className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{sub}</div> : null}
    </div>
  );
}

export function CohortView() {
  const [threshold, setThreshold] = useState<number | null>(null);
  const [data, setData] = useState<CohortResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({
    key: "burdenErrPp",
    dir: -1,
  });

  const load = useCallback(async (level: number | null) => {
    const response = await fetch("/api/cohort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(level === null ? {} : { threshold: level }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { error?: string }).error ?? `Request failed (${response.status}).`);
    }
    return body as CohortResult;
  }, []);

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(
      async () => {
        setLoading(true);
        try {
          const result = await load(threshold);
          if (!alive) return;
          setData(result);
          setError(null);
          if (threshold === null) setThreshold(result.shippedThreshold);
        } catch (cause) {
          if (alive) setError((cause as Error).message);
        } finally {
          if (alive) setLoading(false);
        }
      },
      threshold === null ? 0 : 220,
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [load, threshold]);

  const rows = useMemo(() => {
    if (!data) return [];
    const filtered = data.records.filter((row) =>
      filter === "all" ? true : filter === "pvc" ? row.pvcRef > 0 : row.pvcRef === 0,
    );
    return filtered.slice().sort((a, b) => {
      if (sort.key === "record") return a.record.localeCompare(b.record) * sort.dir;
      const left = (a[sort.key] ?? -1) as number;
      const right = (b[sort.key] ?? -1) as number;
      return (left - right) * sort.dir;
    });
  }, [data, filter, sort]);

  const toggleSort = (key: SortKey) => {
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === 1 ? -1 : 1 } : { key, dir: -1 },
    );
  };

  const exportCsv = () => {
    if (!data) return;
    const head = [
      "record",
      "n_beats",
      "pvc_ref",
      "pvc_pred",
      "sensitivity",
      "ppv",
      "f1",
      "burden_ref_pct",
      "burden_pred_pct",
      "burden_err_pp",
    ];
    const body = rows.map((row) =>
      [
        row.record,
        row.nBeats,
        row.pvcRef,
        row.pvcPred,
        row.sensitivity ?? "",
        row.ppv ?? "",
        row.f1,
        row.burdenRefPct,
        row.burdenPredPct,
        row.burdenErrPp,
      ].join(","),
    );
    const csv = [
      `# threshold=${data.threshold}`,
      `# aggregate: sensitivity=${data.aggregate.sensitivity} ppv=${data.aggregate.ppv} f1=${data.aggregate.f1} burden_mae_pp=${data.aggregate.burdenMaePp}`,
      head.join(","),
      ...body,
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `pvc_scout_cohort_${data.threshold}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const aggregate = data?.aggregate;
  const shipped = data?.shippedThreshold ?? 0.0152;

  return (
    <>
      <PageHeader
        eyebrow="Cohort"
        title="Every held-out record at one threshold"
        description="Re-score all 22 test patients at any decision threshold and watch sensitivity, precision and burden error trade off — computed live from the stored per-beat probabilities."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshIcon size={14} />}
              onClick={() => setThreshold(shipped)}
              disabled={!data || Math.abs((threshold ?? 0) - shipped) < 1e-6}
            >
              Shipped threshold
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<DownloadIcon size={14} />}
              onClick={exportCsv}
              disabled={!data}
            >
              Export CSV
            </Button>
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-4 lg:sticky lg:top-6 lg:self-start">
          <Card>
            <CardHead
              title="Operating point"
              hint="On the held-out records the scores track observed frequency (ECE 0.25 pp), but the usable operating range still sits below 0.5: the cut is chosen for sensitivity, not at the probability of a clinical event."
            />
            <div className="space-y-4 p-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
                    Threshold
                    <Hint label="Every beat above this score is called ventricular ectopic. The shipped value was tuned on the DS1 validation split, never on these test records." />
                  </span>
                  <span className="tnum font-mono text-[12.5px] font-semibold text-ink">
                    {threshold === null ? "—" : threshold.toFixed(4)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={toPosition(threshold ?? shipped)}
                  onChange={(event) => setThreshold(fromPosition(Number(event.target.value)))}
                  className="mt-2.5 w-full"
                  aria-label="Decision threshold"
                  disabled={threshold === null}
                />
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-muted">More flagged</p>
                  <p className="text-[11px] text-muted">More specific</p>
                </div>
              </div>

              <div className="rounded-lg border border-line bg-raised px-2.5 py-2 text-[11.5px] leading-relaxed text-muted">
                <p>
                  Shipped:{" "}
                  <span className="font-mono text-ink-2">{shipped.toFixed(4)}</span> · tuned on
                  validation, applied unchanged to the test set.
                </p>
                <p className="mt-1">
                  Moving the slider is descriptive. Choosing a threshold on these 22 records would
                  be model selection on the test set, and the reported numbers would stop being a
                  held-out estimate.
                </p>
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-line bg-canvas px-2.5 py-2 text-[11.5px] leading-relaxed text-muted">
                <InfoIcon size={14} className="mt-0.5 shrink-0" />
                <span>
                  Beats come from{" "}
                  <span className="font-mono text-ink-2">artifacts/beats_detected.npz</span>, the
                  same matrix the published evaluation scored, so the shipped point reproduces{" "}
                  <span className="font-mono text-ink-2">reports/metrics.json</span> exactly.
                </span>
              </div>
            </div>
          </Card>

          <Card>
            <CardHead title="At this threshold" hint="Pooled over the records shown on the right." />
            <dl className="divide-y divide-line/70">
              {[
                ["Records", aggregate ? aggregate.nRecords.toLocaleString() : "—"],
                ["Beats", aggregate ? aggregate.nBeats.toLocaleString() : "—"],
                [
                  "PVCs · reference / predicted",
                  aggregate
                    ? `${aggregate.pvcRef.toLocaleString()} / ${aggregate.pvcPred.toLocaleString()}`
                    : "—",
                ],
                ["True / false positives", aggregate ? `${aggregate.tp} / ${aggregate.fp}` : "—"],
                ["Missed PVCs", aggregate ? aggregate.fn.toString() : "—"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 px-4 py-2">
                  <dt className="text-[11.5px] text-muted">{label}</dt>
                  <dd className="tnum font-mono text-[12px] font-medium text-ink-2">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        <div className="min-w-0 space-y-4 lg:col-span-8">
          {error ? (
            <Card className="border-pvc/30 bg-pvc-soft/50">
              <div className="flex items-start gap-3 px-4 py-3">
                <AlertIcon size={16} className="mt-0.5 shrink-0 text-pvc" />
                <div>
                  <p className="text-[12.5px] font-semibold text-ink">Could not score the cohort</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{error}</p>
                </div>
              </div>
            </Card>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {aggregate ? (
              <>
                <Stat
                  label="Sensitivity"
                  value={num(aggregate.sensitivity, 3)}
                  sub={aggregate.sensitivity === null ? "no reference PVCs" : `${aggregate.tp} of ${aggregate.tp + aggregate.fn}`}
                  tone="accent"
                  hint="Beat-level recall for the ventricular class, pooled over the held-out records."
                />
                <Stat
                  label="PPV"
                  value={num(aggregate.ppv, 3)}
                  sub={`${aggregate.fp.toLocaleString()} extra calls`}
                  hint="Precision for the ventricular class. Falls quickly as the threshold drops."
                />
                <Stat label="F1" value={num(aggregate.f1, 3)} sub="harmonic mean of the two" />
                <Stat
                  label="Burden MAE"
                  value={aggregate.burdenMaePp === null ? "—" : `${num(aggregate.burdenMaePp, 2)} pp`}
                  sub="mean per-record burden error"
                  tone="danger"
                  hint="Absolute difference between predicted and reference PVC burden, averaged over records. This is what a clinician actually reads."
                />
              </>
            ) : (
              [0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-[92px] rounded-xl" />)
            )}
          </div>

          <Card>
            <CardHead
              title="Trade-off at every threshold"
              hint="Aggregate curves over the selected records. Dashed line: shipped operating point."
              right={
                <div className="flex items-center gap-3 text-[11px] text-muted">
                  <span className="flex items-center gap-1">
                    <span className="text-accent">●</span> sensitivity
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="text-amber">●</span> PPV
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="text-muted">┄</span> F1
                  </span>
                </div>
              }
            />
            {data ? (
              <div className="px-2 pb-2">
                <CurveChart curve={data.curve} threshold={data.threshold} shipped={shipped} />
              </div>
            ) : (
              <div className="p-5">
                <Skeleton className="h-[230px] w-full" />
              </div>
            )}
          </Card>

          <Card>
            <CardHead
              title="Per-record results"
              hint={`${rows.length} of ${data?.records.length ?? 0} held-out records · ${loading ? "recomputing…" : "current threshold"}`}
              right={
                <Segmented<Filter>
                  ariaLabel="Record filter"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "all", label: "All" },
                    { value: "pvc", label: "With PVCs" },
                    { value: "zero", label: "None" },
                  ]}
                />
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-[12px]">
                <thead>
                  <tr className="border-y border-line bg-raised text-left text-[10.5px] tracking-[0.05em] text-muted uppercase">
                    <th className="px-3 py-2 font-medium">
                      <button type="button" onClick={() => toggleSort("record")} className="hover:text-ink">
                        Record {sort.key === "record" ? (sort.dir === 1 ? "↑" : "↓") : ""}
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Beats</th>
                    <th className="px-3 py-2 text-right font-medium">PVC ref</th>
                    <th className="px-3 py-2 text-right font-medium">PVC pred</th>
                    <th className="px-3 py-2 text-right font-medium">
                      <button type="button" onClick={() => toggleSort("sensitivity")} className="hover:text-ink">
                        Se {sort.key === "sensitivity" ? (sort.dir === 1 ? "↑" : "↓") : ""}
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      <button type="button" onClick={() => toggleSort("ppv")} className="hover:text-ink">
                        PPV {sort.key === "ppv" ? (sort.dir === 1 ? "↑" : "↓") : ""}
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Burden ref</th>
                    <th className="px-3 py-2 text-right font-medium">Burden pred</th>
                    <th className="px-3 py-2 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("burdenErrPp")}
                        className="hover:text-ink"
                      >
                        Error {sort.key === "burdenErrPp" ? (sort.dir === 1 ? "↑" : "↓") : ""}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row: CohortRow) => {
                    const level = data?.threshold ?? shipped;
                    return (
                      <tr key={row.record} className="border-b border-line/60 last:border-0 hover:bg-raised">
                        <td className="px-3 py-2">
                          <Link
                            href={`/analyse?record=${row.record}&threshold=${level}`}
                            className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline"
                          >
                            {row.record}
                            <ArrowRightIcon size={11} />
                          </Link>
                          {row.record === "117" ? (
                            <span className="ml-2 text-[10px] text-amber">gate refused</span>
                          ) : null}
                        </td>
                        <td className="tnum px-3 py-2 text-right font-mono text-ink-2">
                          {row.nBeats.toLocaleString()}
                        </td>
                        <td className="tnum px-3 py-2 text-right font-mono text-ink-2">{row.pvcRef}</td>
                        <td className="tnum px-3 py-2 text-right font-mono text-ink-2">{row.pvcPred}</td>
                        <td className="tnum px-3 py-2 text-right font-mono text-ink-2">
                          {row.pvcRef === 0 ? "—" : num(row.sensitivity, 3)}
                        </td>
                        <td className="tnum px-3 py-2 text-right font-mono text-ink-2">
                          {row.pvcRef === 0 ? "—" : num(row.ppv, 3)}
                        </td>
                        <td className="tnum px-3 py-2 text-right font-mono text-ink-2">
                          {pct(row.burdenRefPct)}
                        </td>
                        <td className="tnum px-3 py-2 text-right font-mono text-ink-2">
                          {pct(row.burdenPredPct)}
                        </td>
                        <td
                          className={`tnum px-3 py-2 text-right font-mono ${
                            Math.abs(row.burdenErrPp) >= 5 ? "font-semibold text-pvc" : "text-muted"
                          }`}
                        >
                          {signed(row.burdenErrPp)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="flex items-start gap-1.5 border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-muted">
              <InfoIcon size={13} className="mt-0.5 shrink-0" />
              Records without reference PVCs (like 117) cannot measure sensitivity or PPV — the model
              still flags beats there, which is the morphology-shift failure the runtime gate now
              refuses to report, as documented on the method page.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
