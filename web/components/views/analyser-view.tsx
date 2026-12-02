"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BurdenChart } from "../analyse/burden-chart";
import { EcgStrip } from "../analyse/ecg-strip";
import { FlaggedTable } from "../analyse/flagged-table";
import { VerdictCard } from "../analyse/verdict-card";
import { useAnalysis, STRIP_SPAN_S } from "../app/analysis-provider";
import {
  AlertIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  CopyIcon,
  DownloadIcon,
  InfoIcon,
  ListIcon,
  UploadIcon,
  WaveIcon,
} from "../ui/icons";
import { PageHeader } from "../ui/page-header";
import {
  Badge,
  Button,
  Card,
  CardHead,
  Field,
  Hint,
  Input,
  Segmented,
  Select,
  Skeleton,
  Tooltip,
} from "../ui/primitives";
import { pct, num, signed, clock } from "@/lib/format";
import { analysisMarkdown, downloadText } from "@/lib/report";
import { awardTask } from "@/lib/scout-progress";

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

const fromPosition = (position: number, tuned: number) => {
  const raw = LOG_MIN * Math.pow(LOG_MAX / LOG_MIN, position / 100);
  if (tuned > 0 && Math.abs(raw - tuned) / tuned < 0.05) return tuned;
  return Math.round(raw * 10_000) / 10_000;
};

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

export function AnalyserView() {
  const router = useRouter();
  const {
    metrics,
    recordIndex,
    loadingIndex,
    source,
    setSource,
    record,
    setRecord,
    threshold,
    setThreshold,
    tunedThreshold,
    resetThreshold,
    file,
    setFile,
    fsInput,
    setFsInput,
    units,
    setUnits,
    analysis,
    running,
    error,
    dismissError,
    historySaved,
    runRecord,
    runUpload,
    runFromQuery,
    ensureAnalysis,
    strip,
    stripLoading,
    windowStart,
    setWindowStart,
    stepWindow,
    copyShareLink,
  } = useAnalysis();

  const booted = useRef(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    // Wait for the provider to restore the last record and threshold, otherwise the
    // first automatic run uses the defaults and disagrees with the controls.
    if (booted.current || loadingIndex) return;
    booted.current = true;
    const params = new URLSearchParams(window.location.search);
    const uploadMode = params.get("mode") === "upload";
    if (uploadMode) setSource("upload");
    const target = params.get("record");
    const requestedLevel = Number(params.get("threshold"));
    const level =
      Number.isFinite(requestedLevel) && requestedLevel > 0 && requestedLevel < 1
        ? requestedLevel
        : undefined;
    if (level !== undefined) setThreshold(level);
    if (target && /^\d{3}$/.test(target)) {
      if (
        analysis?.record !== target ||
        (level !== undefined && Math.abs(analysis.threshold - level) > 1e-9)
      ) {
        void runFromQuery(target, level);
      }
    } else if (!uploadMode) {
      // On the upload tab there is no record to run; running one would replace the
      // empty upload panel with a record result the user never asked for.
      void ensureAnalysis();
    }
  }, [
    analysis?.record,
    analysis?.threshold,
    ensureAnalysis,
    loadingIndex,
    runFromQuery,
    setSource,
    setThreshold,
  ]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
      if (!analysis) return;
      event.preventDefault();
      stepWindow(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [analysis, stepWindow]);

  const selectedRow = recordIndex?.rows.find((row) => row.record === record);
  const maxStart = analysis ? Math.max(0, Math.floor(analysis.durationS - STRIP_SPAN_S)) : 0;
  const canRun = source === "record" ? Boolean(record) : Boolean(file);
  const currentStep = analysis ? 3 : running ? 2 : 1;

  const exportReport = () => {
    if (!analysis) return;
    downloadText(
      `pvc_scout_${analysis.record ?? "upload"}_${analysis.threshold.toFixed(4)}.md`,
      analysisMarkdown(analysis),
    );
    awardTask("export-report");
  };

  const onRun = async () => {
    if (source === "record") {
      const result = await runRecord(record, threshold);
      if (result) router.replace(`/analyse?record=${record}`);
    } else {
      // An upload has no record id; leaving ?record= behind would re-run that record on reload.
      router.replace("/analyse?mode=upload");
      await runUpload();
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Analyser"
        title="Read a single-lead ECG"
        description="Run the evaluated pipeline on one of the 22 held-out records, or bring your own signal. Every number is computed live."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<DownloadIcon size={14} />}
              onClick={exportReport}
              disabled={!analysis}
            >
              Report
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<CopyIcon size={14} />}
              onClick={() => void copyShareLink()}
            >
              Copy link
            </Button>
            <Link href="/records">
              <Button variant="ghost" size="sm" icon={<ListIcon size={14} />}>
                Browse records
              </Button>
            </Link>
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* ---------------------------------------------------------------- */}
        {/* Controls                                                         */}
        {/* ---------------------------------------------------------------- */}
        <div className="min-w-0 space-y-4 lg:col-span-4 lg:sticky lg:top-6 lg:self-start">
          <Card>
            <CardHead title="Input" hint="A held-out record or your own lead." />
            <div className="space-y-4 p-4">
              <ol className="flex items-center gap-1.5 text-[11px]">
                {["Source", "Run", "Read"].map((label, index) => {
                  const level = index + 1;
                  const done = level < currentStep;
                  const active = level === currentStep;
                  return (
                    <li key={label} className="flex flex-1 items-center gap-1.5">
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10.5px] font-semibold ${
                          done
                            ? "border-accent bg-accent text-white"
                            : active
                              ? "border-accent bg-accent-soft text-accent"
                              : "border-line-strong bg-surface text-faint"
                        }`}
                      >
                        {done ? <CheckCircleIcon size={11} /> : level}
                      </span>
                      <span className={active ? "font-medium text-ink" : "text-muted"}>{label}</span>
                      {level < 3 ? (
                        <span className={`h-px flex-1 ${done ? "bg-accent/40" : "bg-line"}`} />
                      ) : null}
                    </li>
                  );
                })}
              </ol>

              <Segmented
                ariaLabel="Signal source"
                value={source}
                onChange={(next) => setSource(next)}
                options={[
                  { value: "record", label: "Held-out record" },
                  { value: "upload", label: "Upload ECG" },
                ]}
              />

              {source === "record" ? (
                <Field
                  label="MIT-BIH record"
                  htmlFor="record-select"
                  hint="None of these 22 records were used for training or threshold tuning."
                >
                  <Select
                    id="record-select"
                    value={record}
                    onChange={(event) => setRecord(event.target.value)}
                    disabled={loadingIndex}
                  >
                    {(metrics?.records ?? [record]).map((id) => (
                      <option key={id} value={id}>
                        Record {id}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <>
                  <label
                    htmlFor="ecg-file"
                    className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-raised px-4 py-5 text-center transition hover:border-accent/50 hover:bg-accent-soft/40"
                  >
                    <UploadIcon size={18} className="text-muted" />
                    <span className="text-[12.5px] font-medium text-ink">
                      {file ? file.name : "Choose a CSV or TXT file"}
                    </span>
                    <span className="text-[11px] text-muted">
                      {file
                        ? `${(file.size / 1024).toFixed(0)} KB · click to replace`
                        : "One numeric column per line; time column ignored"}
                    </span>
                    <input
                      id="ecg-file"
                      type="file"
                      accept=".csv,.txt,text/plain,text/csv"
                      className="sr-only"
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Sampling rate (Hz)" htmlFor="fs-input">
                      <Input
                        id="fs-input"
                        type="number"
                        min={50}
                        max={2000}
                        value={fsInput}
                        onChange={(event) => setFsInput(Number(event.target.value))}
                      />
                    </Field>
                    <Field label="Units" htmlFor="units-select">
                      <Select
                        id="units-select"
                        value={units}
                        onChange={(event) => setUnits(event.target.value as "mV" | "uV")}
                      >
                        <option value="mV">mV</option>
                        <option value="uV">µV</option>
                      </Select>
                    </Field>
                  </div>
                </>
              )}

              {source === "record" && selectedRow ? (
                <div
                  className={`flex gap-2 rounded-lg border px-2.5 py-2 text-[11.5px] leading-relaxed ${
                    record === "117"
                      ? "border-amber/25 bg-amber-soft text-amber"
                      : "border-line bg-raised text-muted"
                  }`}
                >
                  {record === "117" ? <AlertIcon size={14} className="mt-0.5 shrink-0" /> : <InfoIcon size={14} className="mt-0.5 shrink-0" />}
                  <span>
                    {record === "117" ? (
                      <>
                        <strong className="font-semibold">Paced rhythm.</strong> Cardiologists
                        labelled 0 PVCs; the model reports ~15%. This is the documented failure
                        mode, included on purpose.
                      </>
                    ) : record === "200" ? (
                      <>
                        <strong className="font-semibold">Ventricular bigeminy.</strong>{" "}
                        {selectedRow.pvcRef} PVCs in {selectedRow.nBeats.toLocaleString()} beats (
                        {selectedRow.burdenRefPct.toFixed(1)}% reference).
                      </>
                    ) : (
                      <>
                        {selectedRow.pvcRef} PVCs in {selectedRow.nBeats.toLocaleString()} beats ·{" "}
                        {selectedRow.burdenRefPct.toFixed(1)}% reference burden.
                      </>
                    )}
                  </span>
                </div>
              ) : null}

              <div className="border-t border-line pt-4">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
                    Decision threshold
                    <Hint label="Lower thresholds flag more beats (higher sensitivity, lower PPV). Scores are not calibrated probabilities, so the tuned value sits far below 0.5." />
                  </span>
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
                  onChange={(event) =>
                    setThreshold(fromPosition(Number(event.target.value), tunedThreshold))
                  }
                  onPointerUp={() => awardTask("tune-threshold")}
                  onKeyUp={() => awardTask("tune-threshold")}
                  className="mt-2.5 w-full"
                  aria-label="Decision threshold"
                />
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-muted">More flagged</p>
                  <button
                    type="button"
                    onClick={resetThreshold}
                    className="text-[11.5px] font-medium text-accent hover:underline"
                  >
                    Reset to tuned {tunedThreshold.toFixed(4)}
                  </button>
                  <p className="text-[11px] text-muted">More specific</p>
                </div>
              </div>

              <Button
                variant="primary"
                className="w-full"
                loading={running}
                onClick={() => void onRun()}
                disabled={!canRun}
                icon={running ? undefined : <WaveIcon size={15} />}
              >
                {running
                  ? "Running pipeline…"
                  : source === "record"
                    ? `Analyse record ${record}`
                    : "Analyse upload"}
              </Button>
              {analysis && Math.abs(analysis.threshold - threshold) > 1e-9 ? (
                <p className="text-center text-[11px] leading-relaxed text-amber">
                  Results below were computed at {analysis.threshold.toFixed(4)}. Run again to
                  apply {threshold.toFixed(4)}.
                </p>
              ) : (
                <p className="text-center text-[11px] text-faint">
                  CPU only · about 4 s for a 30-minute record
                </p>
              )}
            </div>
          </Card>

          <Card>
            <button
              type="button"
              onClick={() => setAdvancedOpen((open) => !open)}
              aria-expanded={advancedOpen}
              className="flex w-full items-center justify-between px-4 py-3 text-left"
            >
              <span className="text-[12.5px] font-medium text-ink-2">How this run is made</span>
              <span className="text-[11px] text-muted">{advancedOpen ? "Hide" : "Show"}</span>
            </button>
            {advancedOpen ? (
              <div className="space-y-2 border-t border-line px-4 py-3 text-[11.5px] leading-relaxed text-muted">
                <p>
                  The browser never touches the model. Next.js calls a FastAPI service that imports
                  <span className="font-mono text-ink-2"> src/ecgpipe.py</span> and
                  <span className="font-mono text-ink-2"> artifacts/model.joblib</span> — the code
                  and weights behind every number in the evaluation.
                </p>
                <p>
                  Filter → QRS detection → 20 features per beat → histogram gradient boosting.
                  Uploads are resampled to 360 Hz first.
                </p>
                <Link href="/method" className="inline-flex items-center gap-1 text-accent hover:underline">
                  Read the full method <ArrowRightIcon size={12} />
                </Link>
              </div>
            ) : null}
          </Card>
        </div>

        {/* ---------------------------------------------------------------- */}
        {/* Results                                                          */}
        {/* ---------------------------------------------------------------- */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {error ? (
            <Card className="border-pvc/30 bg-pvc-soft/50">
              <div className="flex items-start gap-3 px-4 py-3">
                <AlertIcon size={16} className="mt-0.5 shrink-0 text-pvc" />
                <div className="flex-1">
                  <p className="text-[12.5px] font-semibold text-ink">Analysis failed</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{error}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={dismissError}>
                  Dismiss
                </Button>
              </div>
            </Card>
          ) : null}

          {running && !analysis ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2, 3].map((index) => (
                  <Skeleton key={index} className="h-[92px] rounded-xl" />
                ))}
              </div>
              <Card>
                <div className="space-y-3 p-5">
                  <Skeleton className="h-3 w-40" />
                  <Skeleton className="h-[190px] w-full" />
                </div>
              </Card>
              <Card>
                <div className="space-y-2 p-5">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-[160px] w-full" />
                </div>
              </Card>
            </div>
          ) : null}

          {!analysis && !running ? (
            <Card>
              <div className="flex flex-col items-center px-6 py-16 text-center">
                <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-canvas text-muted">
                  <WaveIcon size={20} />
                </span>
                <p className="text-[14px] font-semibold text-ink">Nothing analysed yet</p>
                <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">
                  Pick a held-out record and press Analyse, or upload a single-lead ECG. Results —
                  burden over time, the strip, and every flagged beat — appear here.
                </p>
                <Button
                  className="mt-4"
                  variant="primary"
                  loading={running}
                  onClick={() => void onRun()}
                  disabled={!canRun}
                >
                  Run record {record}
                </Button>
              </div>
            </Card>
          ) : null}

          {analysis ? (
            <div className="animate-rise space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-ink">{analysis.label}</h2>
                  <Badge tone="accent">{analysis.lead}</Badge>
                  <Badge>{clock(analysis.durationS)}</Badge>
                  <Badge>{analysis.fs} Hz</Badge>
                  {historySaved ? (
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
                      <CheckCircleIcon size={13} className="text-accent" /> saved to history
                    </span>
                  ) : null}
                </div>
                <span className="text-[11.5px] text-muted">
                  threshold <span className="tnum font-mono">{analysis.threshold.toFixed(4)}</span>
                </span>
              </div>

              <VerdictCard />

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2, 3].map((index) => (
                  <Skeleton key={index} className="h-[92px] rounded-xl" />
                ))}
              </div>
              <Card>
                <div className="space-y-3 p-5">
                  <Skeleton className="h-3 w-40" />
                  <Skeleton className="h-[190px] w-full" />
                </div>
              </Card>
              <Card>
                <div className="space-y-2 p-5">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-[160px] w-full" />
                </div>
              </Card>
            </div>
          ) : null}

          {!analysis && !running ? (
            <Card>
              <div className="flex flex-col items-center px-6 py-16 text-center">
                <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-canvas text-muted">
                  <WaveIcon size={20} />
                </span>
                <p className="text-[14px] font-semibold text-ink">Nothing analysed yet</p>
                <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">
                  Pick a held-out record and press Analyse, or upload a single-lead ECG. Results —
                  burden over time, the strip, and every flagged beat — appear here.
                </p>
                <Button
                  className="mt-4"
                  variant="primary"
                  loading={running}
                  onClick={() => void onRun()}
                  disabled={!canRun}
                >
                  Run record {record}
                </Button>
              </div>
            </Card>
          ) : null}

          {analysis ? (
            <div className="animate-rise space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-ink">{analysis.label}</h2>
                  <Badge tone="accent">{analysis.lead}</Badge>
                  <Badge>{clock(analysis.durationS)}</Badge>
                  <Badge>{analysis.fs} Hz</Badge>
                  {historySaved ? (
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
                      <CheckCircleIcon size={13} className="text-accent" /> saved to history
                    </span>
                  ) : null}
                </div>
                <span className="text-[11.5px] text-muted">
                  threshold <span className="tnum font-mono">{analysis.threshold.toFixed(4)}</span>
                </span>
              </div>

              {analysis.burdenPredPct !== null && analysis.burdenPredPct >= 10 ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber/25 bg-amber-soft/60 px-4 py-3">
                  <AlertIcon size={15} className="mt-0.5 shrink-0 text-amber" />
                  <p className="text-[12px] leading-relaxed text-ink-2">
                    <strong className="font-semibold text-ink">
                      High predicted burden — {analysis.burdenPredPct.toFixed(1)}%.
                    </strong>{" "}
                    A PVC burden above 10% is a common trigger for cardiology review. Check the
                    flagged beats below before relying on the estimate
                    {analysis.record === "117"
                      ? " — and note this record is paced, the documented failure mode."
                      : "."}
                  </p>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat
                  label="Beats analysed"
                  value={analysis.nBeats.toLocaleString()}
                  sub={`${analysis.beatsDetected.toLocaleString()} detected in the signal`}
                />
                <Stat
                  label="PVC burden · predicted"
                  value={pct(analysis.burdenPredPct)}
                  tone="accent"
                  sub={`${analysis.beatsFlagged.toLocaleString()} beats over the threshold`}
                  hint="Share of detected beats classified as ventricular ectopic."
                />
                {analysis.burdenRefPct !== null ? (
                  <Stat
                    label="PVC burden · reference"
                    value={pct(analysis.burdenRefPct)}
                    sub={`${signed((analysis.burdenPredPct ?? 0) - analysis.burdenRefPct)} pp vs reference`}
                    hint="Share of beats the MIT-BIH cardiologists labelled V (or E)."
                  />
                ) : (
                  <Stat
                    label="Beats flagged"
                    value={analysis.beatsFlagged.toLocaleString()}
                    sub="no reference labels on an upload"
                  />
                )}
                {analysis.sensitivity !== null ? (
                  <Stat
                    label="Sensitivity / PPV"
                    value={`${num(analysis.sensitivity, 2)} / ${num(analysis.ppv, 2)}`}
                    sub="beat level, this record only"
                    hint="Recall and precision for the ventricular class on this single record."
                  />
                ) : (
                  <Stat
                    label="Duration · lead"
                    value={clock(analysis.durationS)}
                    sub={`${analysis.fs} Hz · uploaded signal`}
                  />
                )}
              </div>

              <p className="flex items-start gap-2 px-1 text-[11.5px] leading-relaxed text-muted">
                <InfoIcon size={14} className="mt-0.5 shrink-0" />
                {analysis.detection ? (
                  <span>
                    QRS detection matched {analysis.detection.tp.toLocaleString()} beats to
                    cardiologist marks, missed {analysis.detection.fn} and added{" "}
                    {analysis.detection.fp} extra. Burden uses detected, labelled beats, so it
                    isolates classification error from detection error.
                  </span>
                ) : (
                  <span>
                    Uploaded signal: no reference annotations, so only predicted numbers are shown.
                    Sensitivity and PPV can only be measured on labelled data.
                  </span>
                )}
              </p>

              <Card>
                <CardHead
                  title="PVC burden per minute"
                  hint={`${analysis.timeline.length} minutes with beats · threshold ${analysis.threshold.toFixed(4)}`}
                  right={
                    <Tooltip content="Computed live from the classifier's per-beat probabilities, binned by minute.">
                      <span className="cursor-help text-[11px] text-faint">how it is computed</span>
                    </Tooltip>
                  }
                />
                <BurdenChart
                  points={analysis.timeline}
                  showReference={analysis.burdenRefPct !== null}
                />
              </Card>

              <Card id="ecg-strip" className="scroll-mt-6">
                <CardHead
                  title="ECG strip"
                  hint="12-second window of the filtered signal; every detected beat is marked."
                  right={
                    analysis.durationS > 60 ? (
                      <span className="text-[11px] text-faint">use ← → to step</span>
                    ) : null
                  }
                />
                <EcgStrip
                  strip={strip}
                  loading={stripLoading}
                  windowStart={windowStart}
                  maxStart={maxStart}
                  onWindowStart={setWindowStart}
                  onStep={stepWindow}
                />
              </Card>

              <Card id="flagged-beats" className="scroll-mt-6">
                <CardHead
                  title="Flagged beats"
                  hint="The beats that produced the burden, listed for review."
                  right={
                    <Badge tone="neutral">{analysis.flaggedTotal.toLocaleString()} flagged</Badge>
                  }
                />
                <FlaggedTable
                  beats={analysis.flagged}
                  total={analysis.flaggedTotal}
                  filename={`pvc_scout_flagged_${analysis.record ?? "upload"}.csv`}
                />
              </Card>

              <details className="group rounded-xl border border-line bg-surface px-4 py-3">
                <summary className="cursor-pointer list-none text-[12.5px] font-medium text-ink-2 marker:hidden">
                  Record facts
                  <span className="ml-2 text-[11px] font-normal text-faint group-open:hidden">
                    show
                  </span>
                </summary>
                <dl className="mt-3 grid gap-2 text-[12px] sm:grid-cols-2">
                  <div className="flex justify-between gap-3 border-b border-line/70 py-1.5">
                    <dt className="text-muted">Signal</dt>
                    <dd className="font-mono text-ink-2">
                      {analysis.lead} · {analysis.fs} Hz
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-line/70 py-1.5">
                    <dt className="text-muted">Duration</dt>
                    <dd className="font-mono text-ink-2">{clock(analysis.durationS)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-line/70 py-1.5">
                    <dt className="text-muted">Detected beats</dt>
                    <dd className="font-mono text-ink-2">
                      {analysis.beatsDetected.toLocaleString()}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-line/70 py-1.5">
                    <dt className="text-muted">Model</dt>
                    <dd className="font-mono text-ink-2">gbdt · 20 features</dd>
                  </div>
                </dl>
              </details>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

