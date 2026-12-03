"use client";

import { useMemo, useState } from "react";
import type { Strip, StripBeat } from "@/lib/types";
import { ChevronLeftIcon, ChevronRightIcon } from "../ui/icons";
import { Button, Skeleton, Tooltip } from "../ui/primitives";
import { clock } from "@/lib/format";

const W = 1000;
const H = 250;
const PAD = { top: 16, right: 14, bottom: 24, left: 46 };

function beatStyle(beat: StripBeat): { color: string; label: string; strong: boolean } {
  if (beat.ref === 1) {
    return beat.flagged
      ? { color: "#cf4a4a", label: "PVC · true positive", strong: true }
      : { color: "#7c3aed", label: "missed PVC", strong: true };
  }
  if (beat.flagged) {
    return beat.ref === 0
      ? { color: "#b45309", label: "false alarm", strong: true }
      : { color: "#cf4a4a", label: "flagged PVC", strong: true };
  }
  return { color: "#d5dbe5", label: "normal", strong: false };
}

export function EcgStrip({
  strip,
  loading,
  windowStart,
  maxStart,
  onWindowStart,
  onStep,
}: {
  strip: Strip | null;
  loading: boolean;
  windowStart: number;
  maxStart: number;
  onWindowStart: (seconds: number) => void;
  onStep: (direction: -1 | 1) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);

  const geometry = useMemo(() => {
    if (!strip || strip.signal.length < 2) return null;
    const sorted = [...strip.signal].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.005)];
    const hi = sorted[Math.floor(sorted.length * 0.995)];
    const spread = Math.max(hi - lo, 0.1);
    const yMin = lo - spread * 0.18;
    const yMax = hi + spread * 0.18;
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const sy = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * plotH;
    const stride = Math.max(1, Math.floor(strip.signal.length / 2000));
    const segments: string[] = [];
    for (let i = 0; i < strip.signal.length; i += stride) {
      const x = PAD.left + (i / Math.max(strip.signal.length - 1, 1)) * plotW;
      segments.push(`${segments.length ? "L" : "M"}${x.toFixed(1)},${sy(strip.signal[i]).toFixed(1)}`);
    }
    return { lo, hi, sy, plotW, segments: segments.join(" ") };
  }, [strip]);

  if (!strip || !geometry) {
    return <Skeleton className="mx-5 my-6 h-[210px]" />;
  }

  const sx = (t: number) => PAD.left + ((t - strip.startS) / strip.spanS) * geometry.plotW;
  const hovered = hover !== null ? strip.beats[hover] : null;

  const legend = strip.beats
    .map(beatStyle)
    .filter(
      (item, index, array) => array.findIndex((other) => other.label === item.label) === index,
    );

  return (
    <div className="pb-1">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-2.5">
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label="Previous window"
            onClick={() => onStep(-1)}
            disabled={windowStart <= 0}
            icon={<ChevronLeftIcon size={14} />}
          />
          <Button
            size="sm"
            variant="ghost"
            aria-label="Next window"
            onClick={() => onStep(1)}
            disabled={windowStart >= maxStart}
            icon={<ChevronRightIcon size={14} />}
          />
        </div>
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <span className="sr-only">Window start (seconds)</span>
          <input
            type="range"
            min={0}
            max={Math.max(maxStart, 1)}
            step={1}
            value={Math.min(windowStart, maxStart)}
            onChange={(event) => onWindowStart(Number(event.target.value))}
            className="h-1.5 w-full cursor-pointer"
            aria-label="Window start in seconds"
          />
        </label>
        <span className="tnum shrink-0 font-mono text-[11.5px] text-muted">
          {clock(windowStart)} – {clock(windowStart + strip.spanS)}
        </span>
        {loading ? <span className="text-[11px] text-faint">loading…</span> : null}
      </div>

      <div className="relative px-2 pt-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-pan-y"
          role="img"
          aria-label={`Filtered ECG from ${clock(strip.startS)} to ${clock(strip.startS + strip.spanS)} with ${strip.beats.length} beats marked`}
          onPointerLeave={() => setHover(null)}
        >
          {[0.5, 0.75].map((fraction) => (
            <line
              key={fraction}
              x1={PAD.left}
              x2={W - PAD.right}
              y1={PAD.top + fraction * (H - PAD.top - PAD.bottom)}
              y2={PAD.top + fraction * (H - PAD.top - PAD.bottom)}
              stroke="#f1f4f8"
            />
          ))}

          {strip.beats.map((beat, index) => {
            const style = beatStyle(beat);
            return (
              <g key={`${beat.t}-${index}`}>
                <line
                  x1={sx(beat.t)}
                  x2={sx(beat.t)}
                  y1={PAD.top}
                  y2={H - PAD.bottom}
                  stroke={style.color}
                  strokeWidth={style.strong ? 1.2 : 0.8}
                  opacity={style.strong ? 0.85 : 0.5}
                />
                <rect
                  x={sx(beat.t) - 7}
                  y={PAD.top}
                  width={14}
                  height={H - PAD.top - PAD.bottom}
                  fill="transparent"
                  onPointerEnter={() => setHover(index)}
                  onPointerMove={() => setHover(index)}
                  onPointerDown={() => setHover(index)}
                />
              </g>
            );
          })}

          <path d={geometry.segments} fill="none" stroke="#22303f" strokeWidth={0.9} />

          <line
            x1={PAD.left}
            x2={W - PAD.right}
            y1={H - PAD.bottom}
            y2={H - PAD.bottom}
            stroke="#e6e9ef"
          />
          <text x={PAD.left - 8} y={geometry.sy(geometry.hi) + 3} textAnchor="end" fontSize={10} fill="#98a2b3">
            {geometry.hi.toFixed(2)}
          </text>
          <text
            x={PAD.left - 8}
            y={geometry.sy((geometry.hi + geometry.lo) / 2) + 3}
            textAnchor="end"
            fontSize={10}
            fill="#98a2b3"
          >
            {((geometry.hi + geometry.lo) / 2).toFixed(2)}
          </text>
          <text x={PAD.left - 8} y={geometry.sy(geometry.lo) + 3} textAnchor="end" fontSize={10} fill="#98a2b3">
            {geometry.lo.toFixed(2)}
          </text>
          <text x={PAD.left - 8} y={PAD.top - 4} textAnchor="end" fontSize={9} fill="#c3cad5">
            mV
          </text>
        </svg>

        {hovered ? (
          <div
            className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-lg border border-line bg-surface px-2.5 py-1.5 shadow-lg"
            style={{ left: `${(sx(hovered.t) / W) * 100}%` }}
          >
            <p className="tnum font-mono text-[11px] font-semibold text-ink">
              {hovered.t.toFixed(2)} s
            </p>
            <p className="text-[10.5px] text-muted">
              p(ventricular) {hovered.p.toFixed(3)}
            </p>
            <p className="text-[10.5px]" style={{ color: beatStyle(hovered).color }}>
              {beatStyle(hovered).label}
            </p>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-4 px-5 pb-3 text-[11.5px] text-muted">
        {legend.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1.5">
            <span className="h-3 w-[2px] rounded" style={{ backgroundColor: item.color }} />
            {item.label}
          </span>
        ))}
        <Tooltip content="Each vertical line is a detected R peak; colours compare the prediction with the cardiologist annotation.">
          <span className="cursor-help border-b border-dotted border-faint text-[11px] text-faint">
            what am I looking at?
          </span>
        </Tooltip>
      </div>
    </div>
  );
}
