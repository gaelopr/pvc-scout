"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import type {
  Analysis,
  HistoryState,
  Metrics,
  RecordIndex,
  Source,
  Strip,
} from "@/lib/types";
import { useToast } from "../ui/toast";
import { awardTask } from "@/lib/scout-progress";
import {
  QUEUE_EVENT,
  markRecordReviewed,
  readReviewed,
  resetReviewed as resetReviewedQueue,
} from "@/lib/reading-queue";

export const STRIP_SPAN_S = 12;
const DEFAULT_THRESHOLD = 0.0152;
const STORAGE_KEY = "pvc-scout:selection";

interface AnalysisContextValue {
  metrics: Metrics | null;
  recordIndex: RecordIndex | null;
  history: HistoryState | null;
  bootError: string | null;
  loadingIndex: boolean;

  record: string;
  setRecord: (record: string) => void;
  source: Source;
  setSource: (source: Source) => void;
  threshold: number;
  setThreshold: (threshold: number) => void;
  tunedThreshold: number;
  resetThreshold: () => void;

  file: File | null;
  setFile: (file: File | null) => void;
  fsInput: number;
  setFsInput: (fs: number) => void;
  units: "mV" | "uV";
  setUnits: (units: "mV" | "uV") => void;

  reviewed: string[];
  markReviewed: (record: string) => void;
  resetReviewed: () => void;

  analysis: Analysis | null;
  running: boolean;
  error: string | null;
  dismissError: () => void;
  historySaved: boolean | null;
  runRecord: (target?: string, level?: number) => Promise<Analysis | null>;
  runUpload: () => Promise<Analysis | null>;
  runFromQuery: (record: string, level?: number) => Promise<void>;
  ensureAnalysis: () => Promise<void>;

  strip: Strip | null;
  stripLoading: boolean;
  windowStart: number;
  setWindowStart: (seconds: number) => void;
  stepWindow: (direction: -1 | 1) => void;

  refreshHistory: () => Promise<void>;
  copyShareLink: () => Promise<void>;
}

const AnalysisContext = createContext<AnalysisContextValue | null>(null);

async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${response.status}).`);
  }
  return data as T;
}

/** What a free hosting instance answers while the container is still coming up. */
const WAKE_STATUSES = new Set([502, 503, 504]);

/**
 * Retry an analysis across a cold start. The hosted instance sleeps after 15
 * minutes idle, and the first request after that can fail or time out while the
 * container boots; the same request succeeds a few seconds later.
 */
async function fetchWithWake(
  input: string,
  init: RequestInit,
  onWake?: () => void,
  attempts = 4,
): Promise<Response> {
  let lastError: unknown = new Error("The inference service did not answer.");
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(input, init);
      if (!WAKE_STATUSES.has(response.status)) return response;
      lastError = new Error(`Request failed (${response.status}).`);
    } catch (cause) {
      lastError = cause;
    }
    if (attempt < attempts - 1) {
      onWake?.();
      await new Promise((resolve) => setTimeout(resolve, 4000 * (attempt + 1)));
    }
  }
  throw lastError;
}

export function AnalysisProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { toast } = useToast();

  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [recordIndex, setRecordIndex] = useState<RecordIndex | null>(null);
  const [history, setHistory] = useState<HistoryState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [loadingIndex, setLoadingIndex] = useState(true);

  const [record, setRecordState] = useState("200");
  const [source, setSource] = useState<Source>("record");
  const [threshold, setThresholdState] = useState(DEFAULT_THRESHOLD);
  const [tunedThreshold, setTunedThreshold] = useState(DEFAULT_THRESHOLD);

  const wakeNotified = useRef(false);
  const notifyWake = useCallback(() => {
    if (wakeNotified.current) return;
    wakeNotified.current = true;
    toast("Waking the inference service", {
      description:
        "The free instance sleeps after 15 minutes idle and takes about a minute to wake. This run is retrying by itself.",
      tone: "info",
    });
  }, [toast]);

  const [file, setFile] = useState<File | null>(null);
  const [fsInput, setFsInput] = useState(360);
  const [units, setUnits] = useState<"mV" | "uV">("mV");

  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historySaved, setHistorySaved] = useState<boolean | null>(null);
  const [reviewed, setReviewed] = useState<string[]>([]);
  // Nothing is written to sessionStorage until the stored choice has been read;
  // otherwise the mount-time write would clobber the user's last selection.
  const [storageReady, setStorageReady] = useState(false);

  const [strip, setStrip] = useState<Strip | null>(null);
  const [windowStart, setWindowStart] = useState(0);
  const [stripLoading, setStripLoading] = useState(false);

  const inFlight = useRef(false);
  const restored = useRef(false);

  const refreshHistory = useCallback(async () => {
    try {
      const response = await fetch("/api/history");
      setHistory(await readJson<HistoryState>(response));
    } catch {
      setHistory({ configured: false, rows: [] });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const [metricsResult, recordsResult] = await Promise.allSettled([
          fetch("/api/metrics").then((response) => readJson<Metrics>(response)),
          fetch("/api/records").then((response) => readJson<RecordIndex>(response)),
        ]);
        if (cancelled) return;

        if (metricsResult.status === "fulfilled") {
          const metricsData = metricsResult.value;
          setMetrics(metricsData);
          setTunedThreshold(metricsData.threshold);
          if (!restored.current) {
            restored.current = true;
            let initialRecord = metricsData.records.includes("200")
              ? "200"
              : metricsData.records[0];
            let initialThreshold: number | null = null;
            try {
              const stored = window.sessionStorage.getItem(STORAGE_KEY);
              if (stored) {
                const parsed = JSON.parse(stored) as { record?: string; threshold?: number };
                if (parsed.record && metricsData.records.includes(parsed.record)) {
                  initialRecord = parsed.record;
                }
                if (typeof parsed.threshold === "number" && parsed.threshold > 0) {
                  initialThreshold = parsed.threshold;
                }
              }
            } catch {
              // ignore unreadable storage
            }
            setRecordState(initialRecord);
            setThresholdState(initialThreshold ?? metricsData.threshold);
          }
        } else {
          setBootError(metricsResult.reason instanceof Error ? metricsResult.reason.message : "Could not load the evaluation metrics.");
        }

        if (recordsResult.status === "fulfilled") {
          setRecordIndex(recordsResult.value);
        } else if (!cancelled) {
          setBootError((current) =>
            current ??
            (recordsResult.reason instanceof Error
              ? recordsResult.reason.message
              : "Could not load the held-out record table."),
          );
        }
      } catch (cause) {
        if (!cancelled) setBootError((cause as Error).message);
      } finally {
        if (!cancelled) {
          setLoadingIndex(false);
          setStorageReady(true);
        }
      }
    };

    void bootstrap();
    void refreshHistory();
    return () => {
      cancelled = true;
    };
  }, [refreshHistory]);

  useEffect(() => {
    setReviewed(readReviewed());
    const onQueue = () => setReviewed(readReviewed());
    window.addEventListener(QUEUE_EVENT, onQueue);
    return () => window.removeEventListener(QUEUE_EVENT, onQueue);
  }, []);

  const markReviewed = useCallback((id: string) => markRecordReviewed(id), []);
  const resetReviewed = useCallback(() => resetReviewedQueue(), []);

  useEffect(() => {
    if (!storageReady) return;
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ record, threshold }));
    } catch {
      // storage is optional
    }
  }, [record, storageReady, threshold]);

  const setRecord = useCallback((next: string) => setRecordState(next), []);

  const setThreshold = useCallback((next: number) => setThresholdState(next), []);

  const resetThreshold = useCallback(() => {
    setThresholdState(tunedThreshold);
  }, [tunedThreshold]);

  const applyAnalysis = useCallback(
    (next: Analysis, saved: boolean | null) => {
      setAnalysis(next);
      setStrip(next.strip);
      setWindowStart(next.strip.startS);
      setHistorySaved(saved);
      setError(null);
    },
    [],
  );

  const runRecord = useCallback(
    async (target?: string, level?: number) => {
      if (inFlight.current) return null;
      const id = target ?? record;
      const cut = level ?? threshold;
      // Keep the picker, the deep link and the run in step: a run started from the
      // dashboard or the records table must not leave the form pointing elsewhere.
      setRecordState(id);
      inFlight.current = true;
      setRunning(true);
      setError(null);
      try {
        const response = await fetchWithWake("/api/analyze", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ record: id, threshold: cut }),
        }, notifyWake);
        const data = await readJson<{
          analysis: Analysis;
          history: { saved: boolean; error?: string };
        }>(response);
        applyAnalysis(data.analysis, data.history.saved);
        awardTask("first-run");
        if (id === "117") awardTask("failure-case");
        toast(`Record ${id} analysed`, {
          description: `${data.analysis.burdenPredPct?.toFixed(1) ?? "—"}% predicted burden${
            data.analysis.burdenRefPct !== null
              ? ` · ${data.analysis.burdenRefPct.toFixed(1)}% reference`
              : ""
          }`,
          tone: "success",
        });
        void refreshHistory();
        return data.analysis;
      } catch (cause) {
        const message = (cause as Error).message;
        setError(message);
        toast("Analysis failed", { description: message, tone: "error" });
        return null;
      } finally {
        inFlight.current = false;
        setRunning(false);
      }
    },
    [applyAnalysis, notifyWake, record, refreshHistory, threshold, toast],
  );

  const runUpload = useCallback(async () => {
    if (!file) {
      setError("Attach a CSV or TXT file first.");
      return null;
    }
    if (inFlight.current) return null;
    inFlight.current = true;
    setRunning(true);
    setError(null);
    try {
      // One retry id for this attempt. fetchWithWake reuses the same FormData, so a
      // cold-start retry cannot create a second analysis of the same file.
      const requestId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const form = new FormData();
      form.append("file", file);
      form.append("fs", String(fsInput));
      form.append("units", units);
      form.append("threshold", String(threshold));
      form.append("requestId", requestId);
      const data = await readJson<{
        analysis: Analysis;
        history: { saved: boolean; error?: string };
      }>(await fetchWithWake("/api/analyze-upload", { method: "POST", body: form }, notifyWake));
      applyAnalysis(data.analysis, data.history.saved);
      awardTask("upload");
      toast("Signal analysed", {
        description: `${pluralBeats(data.analysis.nBeats)} · ${data.analysis.burdenPredPct?.toFixed(
          1,
        )}% predicted burden`,
        tone: "success",
      });
      void refreshHistory();
      return data.analysis;
    } catch (cause) {
      const message = (cause as Error).message;
      setError(message);
      toast("Could not analyse that file", { description: message, tone: "error" });
      return null;
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }, [applyAnalysis, file, fsInput, notifyWake, refreshHistory, threshold, toast, units]);

  const runFromQuery = useCallback(
    async (queryRecord: string, level?: number) => {
      setRecordState(queryRecord);
      setSource("record");
      // A deep link can carry its own threshold; otherwise use the session value.
      await runRecord(queryRecord, level ?? threshold);
    },
    [runRecord, threshold],
  );

  const ensureAnalysis = useCallback(async () => {
    if (analysis || inFlight.current) return;
    await runRecord(record, threshold);
  }, [analysis, record, runRecord, threshold]);

  const fetchStrip = useCallback(async (startSeconds: number) => {
    setStripLoading(true);
    try {
      const response = await fetch("/api/strip", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          analysisId: analysis?.id,
          startS: startSeconds,
          spanS: STRIP_SPAN_S,
          // Only used if the service had to rebuild an evicted analysis.
          threshold: analysis?.threshold,
        }),
      });
      setStrip(await readJson<Strip>(response));
    } catch (cause) {
      toast("Could not load that window", { description: (cause as Error).message, tone: "error" });
    } finally {
      setStripLoading(false);
    }
  }, [analysis?.id, analysis?.threshold, toast]);

  useEffect(() => {
    if (!analysis) return;
    if (strip && Math.abs(strip.startS - windowStart) < 0.05) return;
    const timer = window.setTimeout(() => void fetchStrip(windowStart), 200);
    return () => window.clearTimeout(timer);
  }, [analysis, fetchStrip, strip, windowStart]);

  const stepWindow = useCallback(
    (direction: -1 | 1) => {
      if (!analysis) return;
      awardTask("inspect-strip");
      const max = Math.max(0, Math.floor(analysis.durationS - STRIP_SPAN_S));
      setWindowStart(Math.min(max, Math.max(0, windowStart + direction * STRIP_SPAN_S)));
    },
    [analysis, windowStart],
  );

  const copyShareLink = useCallback(async () => {
    if (!analysis?.record) {
      toast("Nothing to link yet", {
        description: "Analyse a held-out record first.",
        tone: "info",
      });
      return;
    }
    const url = `${window.location.origin}/analyse?record=${analysis.record}&threshold=${analysis.threshold}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied", { description: url, tone: "success" });
    } catch {
      toast("Could not copy", { description: url, tone: "error" });
    }
  }, [analysis?.record, toast]);

  const value = useMemo<AnalysisContextValue>(
    () => ({
      metrics,
      recordIndex,
      history,
      bootError,
      loadingIndex,
      record,
      setRecord,
      source,
      setSource,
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
      reviewed,
      markReviewed,
      resetReviewed,
      analysis,
      running,
      error,
      dismissError: () => setError(null),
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
      refreshHistory,
      copyShareLink,
    }),
    [
      analysis,
      bootError,
      copyShareLink,
      ensureAnalysis,
      error,
      fetchStrip,
      file,
      fsInput,
      history,
      historySaved,
      loadingIndex,
      metrics,
      record,
      recordIndex,
      refreshHistory,
      markReviewed,
      resetReviewed,
      resetThreshold,
      reviewed,
      runFromQuery,
      runRecord,
      runUpload,
      running,
      setRecord,
      setThreshold,
      source,
      stepWindow,
      strip,
      stripLoading,
      threshold,
      tunedThreshold,
      units,
      windowStart,
    ],
  );


  return <AnalysisContext.Provider value={value}>{children}</AnalysisContext.Provider>;
}

function pluralBeats(count: number): string {
  return `${count.toLocaleString()} beats`;
}

export function useAnalysis(): AnalysisContextValue {
  const context = useContext(AnalysisContext);
  if (!context) throw new Error("useAnalysis must be used inside AnalysisProvider");
  return context;
}
