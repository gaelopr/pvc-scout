"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import BurdenChart from "./BurdenChart";
import EcgStripView from "./EcgStrip";
import Evaluation from "./Evaluation";
import FlaggedTable from "./FlaggedTable";
import Method from "./Method";
import { Card, CardHead, Metric, Pill, num, pct } from "./ui";
import type { Analysis, HistoryState, Metrics, Source, Strip } from "@/lib/types";

type Tab = "analyse" | "evaluation" | "method";

const TABS: { id: Tab; label: string }[] = [
  { id: "analyse", label: "Analyse" },
  { id: "evaluation", label: "Evaluation" },
  { id: "method", label: "Method & limitations" },
];

const SPAN_S = 12;
const DEFAULT_THRESHOLD = 0.0152;
const LOG_MIN = 0.001;
const LOG_MAX = 0.5;

const toPosition = (threshold: number) =>
  Math.min(
    100,
    Math.max(0, ((Math.log10(Math.max(threshold, LOG_MIN)) - Math.log10(LOG_MIN)) /
      (Math.log10(LOG_MAX) - Math.log10(LOG_MIN))) * 100),
  );

const fromPosition = (position: number, tuned: number) => {
  const raw = LOG_MIN * Math.pow(LOG_MAX / LOG_MIN, position / 100);
  if (tuned > 0 && Math.abs(raw - tuned) / tuned < 0.05) return tuned;
  return Math.round(raw * 10_000) / 10_000;
};

export default function ScoutApp() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  const [source, setSource] = useState<Source>("record");
  const [record, setRecord] = useState("200");
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [file, setFile] = useState<File | null>(null);
  const [fsInput, setFsInput] = useState(360);
  const [units, setUnits] = useState<"mV" | "uV">("mV");

  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [strip, setStrip] = useState<Strip | null>(null);
  const [windowStart, setWindowStart] = useState(0);
  const [stripLoading, setStripLoading] = useState(false);

  const [history, setHistory] = useState<HistoryState | null>(null);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("analyse");

  const autoRan = useRef(false);

  const refreshHistory = useCallback(async () => {
    try {
      const response = await fetch("/api/history");
      const data = (await response.json()) as HistoryState;
      setHistory(data);
    } catch {
      setHistory({ configured: false, rows: [] });
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/metrics")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load the evaluation metrics.");
        return data as Metrics;
      })
      .then((data) => {
        if (cancelled) return;
        setMetrics(data);
        setThreshold(data.threshold);
        setRecord(data.records.includes("200") ? "200" : data.records[0]);
      })
      .catch((cause: Error) => {
        if (!cancelled) setMetricsError(cause.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyAnalysis = useCallback(
    (next: Analysis, saved?: { saved: boolean; error?: string }) => {
      setAnalysis(next);
      setStrip(next.strip);
      setWindowStart(next.strip.startS);
      setError(null);
      setHistoryNote(saved && !saved.saved ? (saved.error ?? null) : null);
      void refreshHistory();
    },
    [refreshHistory],
  );

  const runRecord = async (target: string, level: number) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ record: target, threshold: level }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Analysis failed.");
      applyAnalysis(data.analysis as Analysis, data.history);
      setTab("analyse");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const runUpload = async () => {
    if (!file) {
      setError("Attach a CSV or TXT file first.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("fs", String(fsInput));
      form.append("units", units);
      form.append("threshold", String(threshold));
      const response = await fetch("/api/analyze-upload", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Analysis failed.");
      applyAnalysis(data.analysis as Analysis, data.history);
      setTab("analyse");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!metrics || autoRan.current) return;
    autoRan.current = true;
    const initial = metrics.records.includes("200") ? "200" : metrics.records[0];
    void runRecord(initial, metrics.threshold);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metrics]);

  useEffect(() => {
    if (!analysis) return;
    if (strip && Math.abs(strip.startS - windowStart) < 0.05) return;
    const id = analysis.id;
    const start = windowStart;
    const timer = setTimeout(async () => {
      setStripLoading(true);
      try {
        const response = await fetch("/api/strip", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ analysisId: id, startS: start, spanS: SPAN_S }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load that window.");
        setStrip(data as Strip);
      } catch (cause) {
        setError((cause as Error).message);
      } finally {
        setStripLoading(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [analysis, windowStart, strip]);

  const handleRun = () => {
    if (source === "record") void runRecord(record, threshold);
    else void runUpload();
  };

  const tuned = metrics?.threshold ?? DEFAULT_THRESHOLD;
  const maxStart = analysis ? Math.max(0, Math.floor(analysis.durationS - SPAN_S)) : 0;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-[1320px] items-start gap-3.5 px-6 py-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="PVC Scout logo" width={40} height={40} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[27px] leading-tight font-bold tracking-[-0.02em] text-ink">
              PVC Scout
            </h1>
            <p className="mt-0.5 text-[13px] text-muted">
              Ventricular ectopic beat detection and PVC-burden estimation from one ECG lead
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill>MIT-BIH · 48 records / 47 patients</Pill>
              <Pill>22 held-out records</Pill>
              <Pill>CPU · ~4 s per 30-min record</Pill>
              <Pill tone="warn">Research prototype — not a medical device</Pill>
            </div>
          </div>
          <a
            href="https://github.com/gaelopr/pvc-scout"
            target="_blank"
            rel="noreferrer"
            className="hidden shrink-0 rounded-lg border border-line px-3 py-1.5 text-[12.5px] font-medium text-ink-2 transition hover:border-teal/40 hover:text-teal sm:inline-block"
          >
            Repository ↗
          </a>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1320px] flex-1 gap-5 px-6 py-6 lg:grid-cols-[318px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <Card>
            <CardHead title="Signal" hint="A held-out record, or your own lead." />
            <div className="space-y-4 p-4">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-canvas p-1">
                {(["record", "upload"] as Source[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setSource(option)}
                    className={`rounded-md px-2 py-1.5 text-[12.5px] font-medium transition ${
                      source === option
                        ? "bg-surface text-ink shadow-[0_1px_2px_rgba(15,23,42,0.08)]"
                        : "text-muted hover:text-ink-2"
                    }`}
                  >
                    {option === "record" ? "Held-out record" : "Upload ECG"}
                  </button>
                ))}
              </div>

              {source === "record" ? (
                <div className="space-y-1.5">
                  <label className="text-[11.5px] font-medium tracking-wide text-muted uppercase">
                    Record
                  </label>
                  <select
                    value={record}
                    onChange={(event) => setRecord(event.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] text-ink"
                  >
                    {(metrics?.records ?? [record]).map((id) => (
                      <option key={id} value={id}>
                        Record {id}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11.5px] leading-relaxed text-muted">
                    None of these 22 records were used for training or threshold tuning. 200 shows
                    ventricular bigeminy; 117 is a paced rhythm where the model fails.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label className="text-[11.5px] font-medium tracking-wide text-muted uppercase">
                    CSV or TXT, one ECG column per line
                  </label>
                  <input
                    type="file"
                    accept=".csv,.txt,text/plain,text/csv"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    className="w-full rounded-lg border border-dashed border-line bg-canvas px-2.5 py-2 text-[12px] text-ink-2 file:mr-2 file:rounded file:border-0 file:bg-mint-soft file:px-2 file:py-1 file:text-[11.5px] file:font-medium file:text-teal"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11.5px] text-muted">
                      Sampling rate
                      <input
                        type="number"
                        min={50}
                        max={2000}
                        value={fsInput}
                        onChange={(event) => setFsInput(Number(event.target.value))}
                        className="tnum mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-[12.5px] text-ink"
                      />
                    </label>
                    <label className="text-[11.5px] text-muted">
                      Units
                      <select
                        value={units}
                        onChange={(event) => setUnits(event.target.value as "mV" | "uV")}
                        className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-[12.5px] text-ink"
                      >
                        <option value="mV">mV</option>
                        <option value="uV">µV</option>
                      </select>
                    </label>
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-muted">
                    The last numeric column is read as the ECG; a leading time column is ignored.
                    Resampled to 360 Hz. Uploads have no reference labels, so only predicted numbers
                    are shown.
                  </p>
                </div>
              )}

              <div className="border-t border-line pt-4">
                <div className="flex items-baseline justify-between">
                  <label className="text-[11.5px] font-medium tracking-wide text-muted uppercase">
                    Decision threshold
                  </label>
                  <span className="tnum font-mono text-[12.5px] font-semibold text-ink">
                    {threshold.toFixed(4)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={toPosition(threshold)}
                  onChange={(event) => setThreshold(fromPosition(Number(event.target.value), tuned))}
                  className="mt-2 w-full"
                  aria-label="Decision threshold"
                />
                <div className="flex items-center justify-between">
                  <p className="text-[11.5px] text-muted">
                    Lower → more flagged (higher sensitivity, lower PPV)
                  </p>
                  <button
                    type="button"
                    onClick={() => setThreshold(tuned)}
                    className="text-[11.5px] font-medium text-teal hover:underline"
                  >
                    reset {tuned.toFixed(4)}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRun}
                disabled={loading || (source === "upload" && !file)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal px-4 py-2.5 text-[13.5px] font-semibold text-white transition hover:bg-[#0b5a54] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {loading ? (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                ) : null}
                {loading
                  ? "Analysing…"
                  : source === "record"
                    ? `Analyse record ${record}`
                    : "Analyse upload"}
              </button>
            </div>
          </Card>

          <Card>
            <CardHead
              title="Recent analyses"
              hint="Stored in Supabase."
              right={
                <button
                  type="button"
                  onClick={() => void refreshHistory()}
                  className="text-[11.5px] font-medium text-teal hover:underline"
                >
                  Refresh
                </button>
              }
            />
            <div className="p-3">
              {history?.configured ? (
                history.rows.length > 0 ? (
                  <ul className="divide-y divide-line/70">
                    {history.rows.map((row) => (
                      <li key={row.id} className="flex items-baseline justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-ink">{row.label}</p>
                          <p className="text-[11px] text-muted">
                            {new Date(row.createdAt).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}{" "}
                            · thr {row.threshold.toFixed(4)}
                          </p>
                        </div>
                        <span className="tnum shrink-0 font-mono text-[12px] font-semibold text-teal">
                          {pct(row.burdenPredPct)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-1 py-2 text-[12px] text-muted">
                    No runs stored yet. The next analysis will appear here.
                  </p>
                )
              ) : (
                <p className="px-1 py-2 text-[11.5px] leading-relaxed text-muted">
                  {history?.error ??
                    "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in web/.env.local and run web/supabase/schema.sql to keep a history of runs. Analysis works without it."}
                </p>
              )}
              {historyNote ? (
                <p className="mt-1 border-t border-line pt-2 text-[11px] text-amber">
                  Not saved: {historyNote}
                </p>
              ) : null}
            </div>
          </Card>
        </aside>

        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-1 border-b border-line">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`-mb-px border-b-2 px-3.5 py-2 text-[13px] font-medium transition ${
                  tab === item.id
                    ? "border-teal text-teal"
                    : "border-transparent text-muted hover:text-ink-2"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {metricsError ? (
            <div className="mb-4 rounded-xl border border-amber/40 bg-amber/10 px-4 py-3 text-[12.5px] leading-relaxed text-[#7a4a00]">
              <p className="font-semibold">Evaluation metrics are unavailable.</p>
              <p className="mt-0.5">{metricsError}</p>
            </div>
          ) : null}

          {error ? (
            <div className="mb-4 flex items-start gap-3 rounded-xl border border-pvc/30 bg-pvc/5 px-4 py-3 text-[12.5px] leading-relaxed text-[#8f2f2f]">
              <p className="flex-1">{error}</p>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-[11.5px] font-medium underline"
              >
                dismiss
              </button>
            </div>
          ) : null}

          {tab === "analyse" ? (
            <div className="space-y-4">
              {!analysis && !loading ? (
                <Card className="px-6 py-16 text-center">
                  <p className="text-[14px] font-semibold text-ink">Nothing analysed yet</p>
                  <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">
                    Pick a held-out record and press Analyse, or upload a single-lead ECG. Every
                    number is computed by the pipeline in this repository.
                  </p>
                </Card>
              ) : null}

              {loading && !analysis ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {[0, 1, 2, 3].map((index) => (
                    <div
                      key={index}
                      className="h-[92px] animate-pulse rounded-xl border border-line bg-surface"
                    />
                  ))}
                </div>
              ) : null}

              {analysis ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Metric
                      label="Beats analysed"
                      value={analysis.nBeats.toLocaleString()}
                      sub={`${analysis.beatsDetected.toLocaleString()} detected · lead ${analysis.lead}`}
                    />
                    <Metric
                      label="PVC burden · predicted"
                      value={pct(analysis.burdenPredPct)}
                      tone="accent"
                      sub={`${analysis.beatsFlagged.toLocaleString()} beats over the threshold`}
                    />
                    {analysis.burdenRefPct !== null ? (
                      <Metric
                        label="PVC burden · reference"
                        value={pct(analysis.burdenRefPct)}
                        sub={`${
                          (analysis.burdenPredPct ?? 0) - analysis.burdenRefPct >= 0 ? "+" : ""
                        }${((analysis.burdenPredPct ?? 0) - analysis.burdenRefPct).toFixed(1)} pp vs reference`}
                      />
                    ) : (
                      <Metric
                        label="Beats flagged"
                        value={analysis.beatsFlagged.toLocaleString()}
                        sub="upload has no reference labels"
                      />
                    )}
                    {analysis.sensitivity !== null ? (
                      <Metric
                        label="Sensitivity / PPV"
                        value={`${num(analysis.sensitivity, 2)} / ${num(analysis.ppv, 2)}`}
                        sub="beat level, this record"
                      />
                    ) : (
                      <Metric
                        label="Duration · lead"
                        value={`${(analysis.durationS / 60).toFixed(1)} min`}
                        sub={`${analysis.fs} Hz · ${analysis.lead}`}
                      />
                    )}
                  </div>

                  <p className="px-1 text-[12px] leading-relaxed text-muted">
                    {analysis.detection
                      ? `QRS detection on this record: ${analysis.detection.tp.toLocaleString()} beats matched to cardiologist marks, ${analysis.detection.fn} missed, ${analysis.detection.fp} extra. Burden uses the beats the detector found and labelled, so it isolates classification error from detection error.`
                      : "Uploaded signal: no reference annotations, so only predicted numbers are shown. Sensitivity and PPV can only be measured on labelled data."}
                  </p>

                  <Card>
                    <CardHead
                      title="PVC burden per minute"
                      hint={`${analysis.label} · ${(analysis.durationS / 60).toFixed(0)} min · threshold ${analysis.threshold.toFixed(4)} · hist gradient boosting, 20 features`}
                    />
                    <BurdenChart
                      points={analysis.timeline}
                      showReference={analysis.burdenRefPct !== null}
                    />
                  </Card>

                  <Card>
                    <CardHead
                      title="ECG strip"
                      hint="12-second window of the filtered signal; every beat is marked."
                      right={
                        stripLoading ? (
                          <span className="text-[11px] text-muted">loading window…</span>
                        ) : null
                      }
                    />
                    <div className="px-5 pt-3.5">
                      <label className="flex items-center gap-3 text-[12px] text-muted">
                        <span className="w-24 shrink-0">Window start</span>
                        <input
                          type="range"
                          min={0}
                          max={maxStart}
                          step={1}
                          value={Math.min(windowStart, maxStart)}
                          onChange={(event) => setWindowStart(Number(event.target.value))}
                          className="w-full"
                          aria-label="Window start in seconds"
                        />
                        <span className="tnum w-16 shrink-0 text-right font-mono text-[12px] text-ink-2">
                          {(windowStart / 60).toFixed(1)} min
                        </span>
                      </label>
                    </div>
                    {strip ? (
                      <EcgStripView strip={strip} />
                    ) : (
                      <div className="h-40 animate-pulse rounded-b-2xl bg-canvas" />
                    )}
                  </Card>

                  <Card>
                    <CardHead
                      title="Flagged beats"
                      hint="The beats that produced the burden, listed for review."
                    />
                    <FlaggedTable
                      beats={analysis.flagged}
                      total={analysis.flaggedTotal}
                      filename={`pvc_scout_flagged_${analysis.record ?? "upload"}.csv`}
                    />
                  </Card>
                </>
              ) : null}
            </div>
          ) : null}

          {tab === "evaluation" ? (
            metrics ? (
              <Evaluation metrics={metrics} />
            ) : (
              <Card className="px-6 py-12 text-center text-[12.5px] text-muted">
                Loading the held-out evaluation…
              </Card>
            )
          ) : null}

          {tab === "method" ? <Method /> : null}
        </div>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex w-full max-w-[1320px] flex-wrap items-center justify-between gap-2 px-6 py-4 text-[11.5px] text-muted">
          <p>
            Research prototype. Not a medical device, no regulatory clearance. Every output must be
            reviewed by a clinician and must never be used to start, stop or change treatment.
          </p>
          <p className="font-mono">data: MIT-BIH (ODC-BY 1.0) · code: MIT</p>
        </div>
      </footer>
    </div>
  );
}
