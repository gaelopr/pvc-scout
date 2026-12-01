"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAnalysis } from "../app/analysis-provider";
import {
  AlertIcon,
  BookIcon,
  ChartIcon,
  ChevronRightIcon,
  ClockIcon,
  DatabaseIcon,
  ExternalIcon,
  ListIcon,
  RefreshIcon,
  UploadIcon,
  WaveIcon,
} from "../ui/icons";
import { PageHeader } from "../ui/page-header";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Hint,
  Select,
  Skeleton,
  StatusDot,
  Tooltip,
} from "../ui/primitives";
import { num, pct, relativeTime, signed } from "@/lib/format";

export function DashboardView() {
  const router = useRouter();
  const {
    metrics,
    recordIndex,
    history,
    loadingIndex,
    record,
    setRecord,
    threshold,
    runRecord,
    running,
    runFromQuery,
    refreshHistory,
  } = useAnalysis();
  const [quickRecord, setQuickRecord] = useState(record);
  const [starting, setStarting] = useState(false);

  const start = async (target?: string) => {
    const choice = target ?? quickRecord;
    setStarting(true);
    const result = await runRecord(choice, threshold);
    setStarting(false);
    if (result) router.push(`/analyse?record=${choice}`);
  };

  const burdenRecords = recordIndex?.rows.filter((row) => row.pvcRef > 0).length ?? 0;
  const worst = recordIndex?.rows
    .slice()
    .sort((a, b) => Math.abs(b.burdenErrPp) - Math.abs(a.burdenErrPp))[0];

  const stats = metrics
    ? [
        {
          label: "Sensitivity",
          value: num(metrics.gbdt.test.sensitivity, 3),
          note: `95% CI ${num(metrics.gbdt.ci95.sensitivity?.[0], 3)}–${num(metrics.gbdt.ci95.sensitivity?.[1], 3)}`,
          hint: "Beat-level recall for the ventricular class on 22 held-out patients.",
        },
        {
          label: "PPV",
          value: num(metrics.gbdt.test.ppv, 3),
          note: `95% CI ${num(metrics.gbdt.ci95.ppv?.[0], 3)}–${num(metrics.gbdt.ci95.ppv?.[1], 3)}`,
          hint: "Precision for the ventricular class. The interval is wide because per-record PPV ranges from 0 to 1.",
        },
        {
          label: "Burden MAE",
          value: `${num(metrics.gbdt.burdenMaePp, 2)} pp`,
          note: "per-record PVC burden error",
          hint: "Mean absolute error of predicted burden against the cardiologist reference, in percentage points.",
        },
        {
          label: "QRS detector",
          value: num(metrics.qrs.ppv, 3),
          note: `${num(metrics.qrs.sensitivity, 4)} sensitivity`,
          hint: "Positive predictive value of the Pan–Tompkins-style detector over all 108,658 annotated beats.",
        },
      ]
    : [];

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Ventricular ectopic burden, measured."
        description="One ECG lead in, an auditable PVC burden out — evaluated on 22 patients the model never saw, with the failure cases stated up front."
        meta={
          <>
            <Badge tone="accent">
              <StatusDot /> Pipeline ready
            </Badge>
            <Badge>MIT-BIH · 47 patients</Badge>
            <Badge>CPU · ~4 s per 30-min record</Badge>
            <Badge tone="warn">Research prototype</Badge>
          </>
        }
        actions={
          <>
            <Link href="/analyse?mode=upload">
              <Button variant="secondary" size="sm" icon={<UploadIcon size={14} />}>
                Upload an ECG
              </Button>
            </Link>
            <Link href="/analyse">
              <Button variant="primary" size="sm" icon={<WaveIcon size={15} />}>
                Open analyser
              </Button>
            </Link>
          </>
        }
      />

      {/* Headline metrics */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.length > 0
          ? stats.map((stat) => (
              <Link key={stat.label} href="/evaluation" className="block">
                <Card interactive className="h-full px-4 py-3.5">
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
              </Link>
            ))
          : [0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-[104px] rounded-[14px]" />)}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-12">
        {/* Quick start */}
        <Card className="min-w-0 lg:col-span-7">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="text-[13.5px] font-semibold text-ink">Start a reading</h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Run the evaluated pipeline on a held-out record, or load your own signal.
            </p>
          </div>
          <div className="space-y-3 p-5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="min-w-0 flex-1">
                <Select
                  value={quickRecord}
                  onChange={(event) => setQuickRecord(event.target.value)}
                  aria-label="Held-out record"
                  disabled={loadingIndex}
                >
                  {(metrics?.records ?? [quickRecord]).map((id) => (
                    <option key={id} value={id}>
                      Record {id}
                      {id === "200" ? " — bigeminy" : id === "117" ? " — paced (known failure)" : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                variant="primary"
                loading={starting || running}
                onClick={() => void start()}
                icon={<WaveIcon size={15} />}
              >
                Analyse
              </Button>
            </div>
            <p className="text-[11.5px] leading-relaxed text-muted">
              {recordIndex
                ? `${recordIndex.rows.length} held-out records · ${burdenRecords} carry PVCs · threshold ${threshold.toFixed(4)}`
                : "Loading the held-out record index…"}
            </p>
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <Link href="/records">
                <Button size="sm" variant="secondary" icon={<ListIcon size={14} />}>
                  Browse all records
                </Button>
              </Link>
              <Link href="/analyse?mode=upload">
                <Button size="sm" variant="ghost" icon={<UploadIcon size={14} />}>
                  Bring your own ECG
                </Button>
              </Link>
            </div>
          </div>
        </Card>

        {/* Recent runs */}
        <Card className="min-w-0 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <div>
              <h2 className="text-[13.5px] font-semibold text-ink">Recent analyses</h2>
              <p className="mt-0.5 text-[12px] text-muted">Stored in Supabase.</p>
            </div>
            <Tooltip content="Reload from Supabase">
              <button
                type="button"
                onClick={() => void refreshHistory()}
                aria-label="Refresh recent analyses"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-canvas hover:text-ink"
              >
                <RefreshIcon size={14} />
              </button>
            </Tooltip>
          </div>

          {history?.configured ? (
            history.rows.length > 0 ? (
              <ul className="divide-y divide-line/70">
                {history.rows.slice(0, 5).map((row) => (
                  <li key={row.id}>
                    <Link
                      href={
                        row.record
                          ? `/analyse?record=${row.record}&threshold=${row.threshold}`
                          : "/analyse"
                      }
                      className="flex items-center justify-between gap-3 px-5 py-2.5 transition hover:bg-raised"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-medium text-ink">{row.label}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                          <ClockIcon size={11} />
                          {relativeTime(row.createdAt)} · thr {row.threshold.toFixed(4)}
                        </p>
                      </div>
                      <span className="tnum shrink-0 font-mono text-[13px] font-semibold text-accent">
                        {pct(row.burdenPredPct)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<WaveIcon size={18} />}
                title="No runs stored yet"
                body="Analyses are written here automatically once Supabase is connected. Run one to start the log."
              />
            )
          ) : (
            <div className="px-5 py-4">
              <p className="text-[12.5px] font-semibold text-ink">History is off</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                Analysis works without it. To keep a log of runs, set{" "}
                <code className="rounded bg-canvas px-1 font-mono text-[11px]">SUPABASE_URL</code>{" "}
                and{" "}
                <code className="rounded bg-canvas px-1 font-mono text-[11px]">
                  SUPABASE_SERVICE_ROLE_KEY
                </code>{" "}
                in <code className="font-mono text-[11px]">web/.env.local</code> and apply{" "}
                <code className="font-mono text-[11px]">web/supabase/schema.sql</code>.
              </p>
            </div>
          )}
        </Card>

        {/* Known failure */}
        <Card className="min-w-0 border-amber/25 bg-amber-soft/40 lg:col-span-7">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber/25 bg-surface text-amber">
              <AlertIcon size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[13.5px] font-semibold text-ink">
                Paced rhythms are the known failure
              </h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
                Record 117 is fully paced. Cardiologists scored 0% PVC burden; the model reports
                about 15%, because paced complexes look ventricular and it has almost no paced
                beats in training. Any deployment must detect pacing first and refuse the estimate —
                this version does not.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void runFromQuery("117").then(() => router.push("/analyse?record=117"))}
                  icon={<WaveIcon size={14} />}
                >
                  See it on record 117
                </Button>
                {worst ? (
                  <span className="text-[11.5px] text-muted">
                    Worst burden error across records: {signed(worst.burdenErrPp)} pp on record{" "}
                    {worst.record}.
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </Card>

        {/* Provenance */}
        <Card className="min-w-0 lg:col-span-5">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="text-[13.5px] font-semibold text-ink">Coverage & provenance</h2>
            <p className="mt-0.5 text-[12px] text-muted">What the numbers are measured on.</p>
          </div>
          <dl className="divide-y divide-line/70">
            {[
              ["Dataset", "MIT-BIH Arrhythmia · MLII lead · 360 Hz"],
              [
                "Held-out test",
                metrics
                  ? `${metrics.records.length} records · ${metrics.counts.test_beats.toLocaleString()} beats`
                  : "—",
              ],
              [
                "PVC prevalence",
                metrics ? `${metrics.prevalencePct.toFixed(2)}% in the test set` : "—",
              ],
              ["Model", "Histogram gradient boosting · 20 features"],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 px-5 py-2.5">
                <dt className="text-[11.5px] text-muted">{label}</dt>
                <dd className="text-right text-[12px] font-medium text-ink-2">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-3 border-t border-line px-5 py-3">
            <Link href="/evaluation" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline">
              <ChartIcon size={14} /> Full evaluation
            </Link>
            <Link href="/method" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-2 hover:text-ink">
              <BookIcon size={14} /> Method & limits
            </Link>
            <a
              href="https://github.com/gaelopr/pvc-scout"
              target="_blank"
              rel="noreferrer"
              className="ml-auto inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink"
            >
              Repository <ExternalIcon size={12} />
            </a>
          </div>
        </Card>
      </div>

      <p className="mt-5 flex items-center gap-1.5 px-1 text-[11.5px] text-muted">
        <DatabaseIcon size={13} />
        All figures come from <span className="font-mono">reports/metrics.json</span> and{" "}
        <span className="font-mono">reports/per_record_test.csv</span>, regenerated by{" "}
        <span className="font-mono">src/train_eval.py</span>.
        <Link href="/evaluation" className="ml-1 inline-flex items-center gap-0.5 text-accent hover:underline">
          Verify <ChevronRightIcon size={12} />
        </Link>
      </p>
    </>
  );
}

