"use client";

import type { Reliability } from "@/lib/types";
import { pct } from "@/lib/format";
import { AlertIcon, CheckCircleIcon, InfoIcon } from "../ui/icons";
import { Card } from "../ui/primitives";

/**
 * The reliability gates. They are measurements on the signal and on the model's
 * inputs, so they are shown before the verdict: a blocked run must never be read
 * as a burden, whatever the number would have been.
 */
export function ReliabilityBanner({ reliability }: { reliability: Reliability }) {
  const { gates, scoring, burdenCi95, quality } = reliability;
  const blocking = gates.filter((gate) => gate.severity === "block");
  const warnings = gates.filter((gate) => gate.severity === "warn");
  const refused = scoring === "refused";

  const tone = refused
    ? "border-pvc/35 bg-pvc-soft/50"
    : warnings.length > 0
      ? "border-amber/30 bg-amber-soft/40"
      : "border-line bg-raised";

  const headline = refused
    ? "Not scored — reliability gate failed"
    : warnings.length === 1
      ? "One thing to check before you use this number"
      : warnings.length > 1
        ? `${warnings.length} things to check before you use this number`
        : "Reliability checks passed";

  const shown = refused ? blocking : warnings;

  return (
    <Card className={`min-w-0 ${tone}`}>
      <div className="flex items-start gap-3 px-4 py-3.5">
        <span
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border bg-surface ${
            refused
              ? "border-pvc/30 text-pvc"
              : warnings.length > 0
                ? "border-amber/30 text-amber"
                : "border-accent/25 text-accent"
          }`}
        >
          {refused ? (
            <AlertIcon size={15} />
          ) : warnings.length > 0 ? (
            <InfoIcon size={15} />
          ) : (
            <CheckCircleIcon size={15} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-ink">{headline}</p>

          {shown.length === 0 ? (
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              The record has one dominant beat morphology and a measurable rate
              {burdenCi95
                ? `; the 95% interval for the burden is ${pct(burdenCi95[0])}–${pct(burdenCi95[1])}.`
                : "."}{" "}
              {quality && quality.level === "ok"
                ? "The uploaded signal passed the flatline, clipping, hum and rate checks."
                : null}
            </p>
          ) : (
            <ul className="mt-1.5 space-y-2">
              {shown.map((gate) => (
                <li key={gate.id} className="text-[12px] leading-relaxed">
                  <span className="font-medium text-ink-2">{gate.title}.</span>{" "}
                  <span className="text-ink-2">{gate.detail}</span>
                </li>
              ))}
            </ul>
          )}

          {refused ? (
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
              The strip, the per-minute burden and every flagged beat are still
              shown, so the evidence behind the gate can be read and challenged.
              {burdenCi95
                ? ` For reference, a number built on these beats would sit at ${pct(burdenCi95[0])}–${pct(burdenCi95[1])}.`
                : ""}
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
