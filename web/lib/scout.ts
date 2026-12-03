/**
 * Reading logic for the Scout interface: clinical zones, the automatic verdict
 * and the live insights. Everything here is derived from the analysis the Python
 * pipeline returned — no numbers are invented in the browser.
 */
import type { Analysis } from "./types";

export type ZoneKey = "none" | "low" | "borderline" | "high";

export interface Zone {
  key: ZoneKey;
  label: string;
  /** Hex colour, used by the SVG gauge. */
  color: string;
  /** Tailwind text colour for HTML. */
  text: string;
  /** Tailwind background tint. */
  soft: string;
  advice: string;
}

const ZONES: Record<ZoneKey, Zone> = {
  none: {
    key: "none",
    label: "Not scored",
    color: "#98a2b3",
    text: "text-muted",
    soft: "bg-canvas",
    advice: "There is no predicted burden to interpret.",
  },
  low: {
    key: "low",
    label: "Low burden",
    color: "#0d7a72",
    text: "text-accent",
    soft: "bg-accent-soft",
    advice: "Below the 10% review band used in this prototype. Keep the flagged beats in the record.",
  },
  borderline: {
    key: "borderline",
    label: "Borderline",
    color: "#b45309",
    text: "text-amber",
    soft: "bg-amber-soft",
    advice: "In the 10–15% band that usually triggers cardiology work-up. Confirm on a longer strip.",
  },
  high: {
    key: "high",
    label: "High burden",
    color: "#cf4a4a",
    text: "text-pvc",
    soft: "bg-pvc-soft",
    advice: "Above 15%: a review trigger, not a diagnosis. Check the flagged beats for artefact or pacing.",
  },
};

export function burdenZone(burden: number | null): Zone {
  if (burden === null || Number.isNaN(burden)) return ZONES.none;
  if (burden >= 15) return ZONES.high;
  if (burden >= 10) return ZONES.borderline;
  if (burden > 0) return ZONES.low;
  return ZONES.low;
}

export interface Triage {
  level: "ok" | "watch" | "alert";
  headline: string;
  detail: string;
  action: string;
  paced: boolean;
}

/**
 * The single sentence a reader should act on. A failed reliability gate comes
 * before any burden band: if the measurement does not hold, there is no number
 * to interpret and no band to colour.
 */
export function triage(analysis: Analysis): Triage {
  const burden = analysis.burdenPredPct;
  const blocked = (analysis.reliability?.gates ?? []).filter(
    (gate) => gate.severity === "block",
  );

  if (blocked.length > 0) {
    return {
      level: "alert",
      headline: `Burden withheld — ${blocked[0].title.toLowerCase()}`,
      detail: `${blocked[0].detail} The score exists, but without a measurement that holds for this signal a percentage would be read as a burden that was never demonstrated.`,
      action: "Read the strip and the flagged beats by hand; do not carry a burden out of this record.",
      paced: false,
    };
  }

  if (burden === null) {
    return {
      level: "watch",
      headline: "Signal accepted, burden not computable",
      detail:
        "The detector did not find enough beats to form a denominator. Try a longer or cleaner lead before drawing a conclusion.",
      action: "Upload a longer single-lead segment at a known sampling rate.",
      paced: false,
    };
  }

  if (burden >= 15) {
    return {
      level: "alert",
      headline: `High predicted burden — ${burden.toFixed(1)}%`,
      detail:
        "Above 15% sits in the band that usually prompts work-up for PVC-induced cardiomyopathy. Verify the flagged beats first: artefact and paced beats inflate this number.",
      action: "Open the flagged beats and the busiest minute before reporting.",
      paced: false,
    };
  }

  if (burden >= 10) {
    return {
      level: "watch",
      headline: `Borderline burden — ${burden.toFixed(1)}%`,
      detail:
        "The estimate lands in the 10–15% review band. A single 30-minute lead is a screening input, not a Holter replacement.",
      action: "Compare against the reference in the strip, then consider a full recording.",
      paced: false,
    };
  }

  return {
    level: "ok",
    headline: `Low burden — ${burden.toFixed(1)}%`,
    detail:
      "Fewer than one beat in ten is classified ventricular. That is below the review band, and a zero is not proof of a zero: false positives still occur.",
    action: "Spot-check two flagged beats, then close the reading.",
    paced: false,
  };
}

export interface Insight {
  id: string;
  tone: "ok" | "warn" | "info";
  title: string;
  detail: string;
  /** Minute index the reader can jump to, when the insight points at one. */
  minute?: number;
}

/** Feedback the interface can give while the user interacts with a result. */
export function insights(analysis: Analysis, tunedThreshold: number): Insight[] {
  const list: Insight[] = [];

  if (analysis.burdenRefPct !== null && analysis.burdenPredPct !== null) {
    const delta = analysis.burdenPredPct - analysis.burdenRefPct;
    const close = Math.abs(delta) < 2;
    list.push({
      id: "reference",
      tone: close ? "ok" : "warn",
      title: close
        ? `Agrees with the cardiologist reference (${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pp)`
        : `Off the reference by ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pp`,
      detail: `Predicted ${analysis.burdenPredPct.toFixed(1)}% against a reference of ${analysis.burdenRefPct.toFixed(1)}%. Two percentage points is the held-out mean error, so this is ${
        close ? "an ordinary reading" : "a larger miss than average"
      }.`,
    });
  }

  if (analysis.detection) {
    const { fn, fp } = analysis.detection;
    list.push({
      id: "detection",
      tone: fn > 0 ? "warn" : "ok",
      title: fn > 0 ? `${fn} beat${fn === 1 ? "" : "s"} missed by the detector` : "Detector found every annotated beat",
      detail:
        fn > 0
          ? `Missed beats never enter the burden denominator. The classifier also added ${fp} extra beat${fp === 1 ? "" : "s"} here.`
          : `No missed beats in this record; the classifier added ${fp} extra beat${fp === 1 ? "" : "s"} over the threshold.`,
    });
  }

  const peak = [...analysis.timeline].sort((a, b) => b.pred - a.pred)[0];
  if (peak && peak.pred >= 2) {
    list.push({
      id: "peak",
      tone: "info",
      title: `Busiest minute: minute ${peak.t.toFixed(0)} at ${peak.pred.toFixed(1)}%`,
      detail:
        "Ectopy is rarely uniform across a recording. Read that window first — it is where the flagged beats concentrate.",
      minute: Math.floor(peak.t * 60),
    });
  }

  const ratio = tunedThreshold > 0 ? analysis.threshold / tunedThreshold : 1;
  if (ratio < 0.8) {
    list.push({
      id: "threshold-low",
      tone: "warn",
      title: "Threshold below the tuned value",
      detail: `Running at ${analysis.threshold.toFixed(4)} instead of ${tunedThreshold.toFixed(4)} flags more beats: sensitivity rises and precision falls. Useful for finding misses, not for a reported burden.`,
    });
  } else if (ratio > 1.2) {
    list.push({
      id: "threshold-high",
      tone: "warn",
      title: "Threshold above the tuned value",
      detail: `Running at ${analysis.threshold.toFixed(4)} instead of ${tunedThreshold.toFixed(4)} drops beats that the evaluated setting would keep. The held-out metrics no longer describe this reading.`,
    });
  } else if (analysis.record) {
    list.push({
      id: "threshold-ok",
      tone: "ok",
      title: "Running at the evaluated threshold",
      detail: "The numbers on screen come from the same operating point as the held-out results.",
    });
  }

  return list.slice(0, 4);
}
