"use client";

import Link from "next/link";
import { useAnalysis } from "../app/analysis-provider";
import { AlertIcon, ArrowRightIcon, ChartIcon, CheckCircleIcon, InfoIcon } from "../ui/icons";
import { Badge, Button, Card, Tooltip } from "../ui/primitives";
import { burdenZone, insights, triage } from "@/lib/scout";
import { awardTask } from "@/lib/scout-progress";

const SCALE_MAX = 30;
const R = 62;
const CX = 90;
const CY = 82;

function polar(angleDeg: number, radius = R): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [CX + radius * Math.cos(rad), CY - radius * Math.sin(rad)];
}

function arc(fromDeg: number, toDeg: number, radius = R): string {
  const [x1, y1] = polar(fromDeg, radius);
  const [x2, y2] = polar(toDeg, radius);
  return `M${x1.toFixed(2)},${y1.toFixed(2)} A${radius},${radius} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)}`;
}

const angleFor = (burden: number) => 180 - (Math.min(Math.max(burden, 0), SCALE_MAX) / SCALE_MAX) * 180;

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * The verdict: a burden gauge with clinical bands, the automatic triage sentence
 * and the insights that change as the reading changes.
 */
export function VerdictCard() {
  const { analysis, tunedThreshold, setWindowStart } = useAnalysis();
  if (!analysis) return null;

  const burden = analysis.burdenPredPct;
  const zone = burdenZone(burden);
  const verdict = triage(analysis);
  const list = insights(analysis, tunedThreshold);
  const busiestMinute = list.find((item) => item.minute !== undefined)?.minute;

  const tone =
    verdict.level === "alert"
      ? "border-pvc/30 bg-pvc-soft/40"
      : verdict.level === "watch"
        ? "border-amber/25 bg-amber-soft/40"
        : "border-accent/20 bg-accent-soft/30";

  return (
    <Card className={`min-w-0 overflow-hidden ${tone}`}>
      <div className="grid gap-5 p-5 lg:grid-cols-[200px_1fr]">
        <div className="flex flex-col items-center">
          <svg
            viewBox="0 0 180 104"
            className="w-full max-w-[210px]"
            role="img"
            aria-label={`PVC burden gauge: ${burden === null ? "not scored" : `${burden.toFixed(1)} percent`}`}
          >
            <path d={arc(180, 120)} stroke="#e6e9ef" strokeWidth={11} fill="none" strokeLinecap="round" />
            <path d={arc(120, 90)} stroke="#f3e2cf" strokeWidth={11} fill="none" strokeLinecap="butt" />
            <path d={arc(90, 0)} stroke="#f6dcdc" strokeWidth={11} fill="none" strokeLinecap="butt" />
            {burden !== null ? (
              <path
                d={arc(180, angleFor(burden))}
                stroke={zone.color}
                strokeWidth={11}
                fill="none"
                strokeLinecap="round"
              />
            ) : null}
            {[0, 10, 15, 30].map((tick) => {
              const [x, y] = polar(angleFor(tick), R + 12);
              return (
                <text
                  key={tick}
                  x={x}
                  y={y + 3}
                  textAnchor="middle"
                  fontSize={9}
                  fill="#98a2b3"
                >
                  {tick}
                </text>
              );
            })}
            <text x={CX} y={CY - 12} textAnchor="middle" fontSize={27} fontWeight={600} fill="#0b1220">
              {burden === null ? "—" : `${burden.toFixed(1)}%`}
            </text>
            <text x={CX} y={CY + 6} textAnchor="middle" fontSize={9.5} fill="#6b7688">
              predicted PVC burden
            </text>
          </svg>
          <Badge
            tone={zone.key === "high" ? "danger" : zone.key === "borderline" ? "warn" : "accent"}
            className="mt-1"
          >
            {zone.label} · band 10 / 15%
          </Badge>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border bg-surface ${
                verdict.level === "alert"
                  ? "border-pvc/30 text-pvc"
                  : verdict.level === "watch"
                    ? "border-amber/30 text-amber"
                    : "border-accent/25 text-accent"
              }`}
            >
              {verdict.level === "alert" ? (
                <AlertIcon size={15} />
              ) : verdict.level === "watch" ? (
                <InfoIcon size={15} />
              ) : (
                <CheckCircleIcon size={15} />
              )}
            </span>
            <h2 className="text-[15px] font-semibold text-ink">{verdict.headline}</h2>
            {analysis.record ? <Badge>record {analysis.record}</Badge> : <Badge>upload</Badge>}
          </div>
          <p className="mt-2 max-w-2xl text-[12.5px] leading-relaxed text-ink-2">{verdict.detail}</p>
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            <span className="font-medium text-ink-2">Next step:</span> {verdict.action}
          </p>

          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {list.map((item) => (
              <li key={item.id} className="flex gap-2 rounded-lg border border-line bg-surface px-2.5 py-2">
                <span
                  className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                    item.tone === "warn" ? "bg-amber" : item.tone === "ok" ? "bg-accent" : "bg-faint"
                  }`}
                />
                <span className="min-w-0">
                  <span className="block text-[11.5px] leading-snug font-medium text-ink">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-muted">{item.detail}</span>
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => scrollToId("flagged-beats")}>
              Review flagged beats
            </Button>
            {typeof busiestMinute === "number" ? (
              <Tooltip content="Move the ECG strip to the minute with the highest predicted burden.">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setWindowStart(busiestMinute);
                    awardTask("inspect-strip");
                    window.setTimeout(() => scrollToId("ecg-strip"), 80);
                  }}
                >
                  Jump to minute {Math.floor(busiestMinute / 60)}
                </Button>
              </Tooltip>
            ) : null}
            <Link
              href="/cohort"
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline"
            >
              <ChartIcon size={14} /> Compare at cohort level <ArrowRightIcon size={12} />
            </Link>
          </div>
        </div>
      </div>
    </Card>
  );
}
