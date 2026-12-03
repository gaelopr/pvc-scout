export type Source = "record" | "upload";

export interface TimelinePoint {
  t: number;
  pred: number;
  ref: number | null;
}

export interface StripBeat {
  t: number;
  p: number;
  flagged: boolean;
  ref: number | null;
}

export interface Strip {
  startS: number;
  spanS: number;
  fs: number;
  signal: number[];
  beats: StripBeat[];
}

export interface BeatReason {
  feature: string;
  label: string;
  value: number;
  unit: string;
  z: number;
  direction: "higher" | "lower";
}

export interface ReliabilityGate {
  id: string;
  severity: "warn" | "block";
  title: string;
  detail: string;
}

export interface SignalQuality {
  level: "ok" | "warn" | "bad";
  flags: ReliabilityGate[];
  metrics: {
    flatlineS: number;
    clippingPct: number;
    spanMv: number;
    humPct: number;
    bpm: number | null;
    nBeats: number;
  };
}

export interface TemplateShift {
  startMinute: number;
  endMinute: number;
  nMinutes: number;
  beatShare: number;
  templateCorr: number;
  burdenInsidePct: number;
  burdenOutsidePct: number;
}

export interface Reliability {
  level: "ok" | "warn" | "poor";
  scoring: "reported" | "refused";
  gates: ReliabilityGate[];
  templateShift: TemplateShift | null;
  burdenCi95: [number, number] | null;
  quality: SignalQuality | null;
}

export interface FlaggedBeat {
  t: number;
  p: number;
  ref: string | null;
  rrPrevMs: number | null;
  rrRatio: number | null;
  qrsMs: number | null;
  reasons: BeatReason[];
}

export interface Analysis {
  id: string;
  source: Source;
  label: string;
  record: string | null;
  fs: number;
  durationS: number;
  lead: string;
  nBeats: number;
  beatsDetected: number;
  threshold: number;
  burdenPredPct: number | null;
  burdenRefPct: number | null;
  beatsFlagged: number;
  sensitivity: number | null;
  ppv: number | null;
  detection: { tp: number; fp: number; fn: number } | null;
  timeline: TimelinePoint[];
  strip: Strip;
  flagged: FlaggedBeat[];
  flaggedTotal: number;
  reliability: Reliability;
}

export interface ModelScores {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  sensitivity: number;
  ppv: number;
  specificity: number;
  f1: number;
  n: number;
}

export interface ComparisonRow {
  model: string;
  nFeatures: number;
  threshold: number;
  valF1: number;
  sensitivity: number;
  ppv: number;
  f1: number;
  specificity: number;
  burdenMaePp: number;
}

export interface WorstRow {
  record: string;
  nBeats: number;
  pvcRef: number;
  pvcPred: number;
  burdenRefPct: number;
  burdenPredPct: number;
  burdenErrPp: number;
}

export interface RecordRow {
  record: string;
  nBeats: number;
  pvcRef: number;
  pvcPred: number;
  sensitivity: number | null;
  ppv: number | null;
  burdenRefPct: number;
  burdenPredPct: number;
  burdenErrPp: number;
}

export interface RecordIndex {
  rows: RecordRow[];
  threshold: number;
}

export interface Metrics {
  records: string[];
  threshold: number;
  counts: {
    train_beats: number;
    val_beats: number;
    test_beats: number;
    test_pvc: number;
  };
  prevalencePct: number;
  qrs: { sensitivity: number; ppv: number; beats: number };
  gbdt: {
    test: ModelScores;
    ci95: Record<string, [number, number]>;
    burdenMaePp: number;
  };
  oracle: { sensitivity: number; ppv: number };
  no202: { sensitivity: number; ppv: number };
  comparison: ComparisonRow[];
  worst: WorstRow[];
}

export interface CohortRow {
  record: string;
  nBeats: number;
  pvcRef: number;
  pvcPred: number;
  tp: number;
  fp: number;
  fn: number;
  sensitivity: number | null;
  ppv: number | null;
  f1: number;
  burdenRefPct: number;
  burdenPredPct: number;
  burdenErrPp: number;
}

export interface CohortAggregate {
  nRecords: number;
  nBeats: number;
  pvcRef: number;
  pvcPred: number;
  tp: number;
  fp: number;
  fn: number;
  sensitivity: number | null;
  ppv: number | null;
  f1: number;
  burdenMaePp: number | null;
}

export interface CohortCurvePoint {
  threshold: number;
  sensitivity: number;
  ppv: number;
  f1: number;
  burdenMaePp: number;
}

export interface CohortResult {
  threshold: number;
  shippedThreshold: number;
  records: CohortRow[];
  aggregate: CohortAggregate;
  curve: CohortCurvePoint[];
  selected: string[];
}

export interface HistoryRow {
  id: string;
  createdAt: string;
  source: Source;
  label: string;
  record: string | null;
  threshold: number;
  burdenPredPct: number | null;
  burdenRefPct: number | null;
  nBeats: number;
  beatsFlagged: number;
}

export interface HistoryState {
  configured: boolean;
  rows: HistoryRow[];
  error?: string;
}
