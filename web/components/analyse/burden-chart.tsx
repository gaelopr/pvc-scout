"use client";

import { useMemo, useRef, useState } from "react";
import type { TimelinePoint } from "@/lib/types";

const W = 1000;
const H = 224;
const PAD = { top: 18, right: 18, bottom: 30, left: 42 };

export function BurdenChart({
  points,
  showReference,
}: {
  points: TimelinePoint[];
  showReference: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const geometry = useMemo(() => {
    if (points.length === 0) return null;
    const xs = points.map((point) => point.t);
    const xMin = Math.min(...xs);
    const xMax = Math.max(...xs);
    const values = points.flatMap((point) =>
      showReference && point.ref !== null ? [point.pred, point.ref] : [point.pred],
    );
    const yMax = Math.min(100, Math.max(5, Math.ceil(Math.max(...values) / 5) * 5));

    const sx = (t: number) =>
      PAD.left +
      (xMax === xMin ? 0.5 : (t - xMin) / (xMax - xMin)) * (W - PAD.left - PAD.right);
    const sy = (v: number) =>
      PAD.top + (1 - Math.min(Math.max(v, 0), yMax) / yMax) * (H - PAD.top - PAD.bottom);

    const path = (key: "pred" | "ref") =>
      points
        .filter((point) => point[key] !== null)
        .map(
          (point, index) =>
            `${index ? "L" : "M"}${sx(point.t).toFixed(1)},${sy(point[key] as number).toFixed(1)}`,
        )
        .join(" ");

    return { xMin, xMax, yMax, sx, sy, path, predPath: path("pred") };
  }, [points, showReference]);

  if (!geometry) {
    return <p className="px-5 py-12 text-center text-[12.5px] text-muted">No beats to plot.</p>;
  }

  const { xMin, xMax, yMax, sx, sy, path, predPath } = geometry;
  const areaPath = `${predPath} L${sx(xMax).toFixed(1)},${sy(0).toFixed(1)} L${sx(xMin).toFixed(
    1,
  )},${sy(0).toFixed(1)} Z`;
  const yTicks = [0, yMax / 2, yMax];
  const xSpan = xMax - xMin;
  const xTicks =
    xSpan === 0 ? [xMin] : [0, 0.25, 0.5, 0.75, 1].map((fraction) => xMin + fraction * xSpan);
  // Short uploads span seconds, not minutes: label them that way so five ticks
  // never collapse into the same "0 min".
  const xLabel = (t: number) =>
    xSpan > 0 && xSpan < 5 ? `${Math.round(t * 60)} s` : `${Math.round(t)} min`;
  const active = hover !== null ? points[hover] : null;

  const pickIndex = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((clientX - rect.left) / rect.width) * W;
    const ratio = (x - PAD.left) / (W - PAD.left - PAD.right);
    if (ratio < -0.02 || ratio > 1.02) {
      setHover(null);
      return;
    }
    setHover(Math.round(Math.min(Math.max(ratio, 0), 1) * (points.length - 1)));
  };

  return (
    <div className="relative px-2 pt-3 pb-1">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-pan-y"
        role="img"
        aria-label={`PVC burden per minute, predicted${showReference ? " and reference" : ""}`}
        onPointerMove={(event) => pickIndex(event.clientX)}
        onPointerLeave={() => setHover(null)}
        onPointerDown={(event) => pickIndex(event.clientX)}
      >
        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={sy(tick)}
              y2={sy(tick)}
              stroke="#eef1f5"
              strokeWidth={1}
            />
            <text x={PAD.left - 8} y={sy(tick) + 3.5} textAnchor="end" fontSize={10} fill="#98a2b3">
              {tick.toFixed(tick % 1 === 0 ? 0 : 1)}%
            </text>
          </g>
        ))}

        <path d={areaPath} fill="#0d7a72" opacity={0.08} />
        {showReference ? (
          <path d={path("ref")} fill="none" stroke="#cf4a4a" strokeWidth={1.5} opacity={0.75} />
        ) : null}
        <path d={predPath} fill="none" stroke="#0d7a72" strokeWidth={1.9} strokeLinejoin="round" />

        {active ? (
          <g>
            <line
              x1={sx(active.t)}
              x2={sx(active.t)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="#0b1220"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.25}
            />
            {showReference && active.ref !== null ? (
              <circle cx={sx(active.t)} cy={sy(active.ref)} r={3.2} fill="#cf4a4a" />
            ) : null}
            <circle cx={sx(active.t)} cy={sy(active.pred)} r={3.4} fill="#0d7a72" />
          </g>
        ) : null}

        {xTicks.map((tick, index) => (
          <text
            key={`x-${index}`}
            x={sx(tick)}
            y={H - 9}
            textAnchor={
              xTicks.length === 1
                ? "middle"
                : index === 0
                  ? "start"
                  : index === xTicks.length - 1
                    ? "end"
                    : "middle"
            }
            fontSize={10}
            fill="#98a2b3"
          >
            {xLabel(tick)}
          </text>
        ))}
      </svg>

      {active ? (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-[132px] -translate-x-1/2 rounded-lg border border-line bg-surface px-2.5 py-2 shadow-lg"
          style={{ left: `${(sx(active.t) / W) * 100}%` }}
        >
          <p className="text-[10.5px] font-medium tracking-wide text-faint uppercase">
            minute {active.t.toFixed(0)}
          </p>
          <p className="mt-0.5 flex items-baseline justify-between gap-3 text-[12px]">
            <span className="text-muted">predicted</span>
            <span className="tnum font-mono font-semibold text-accent">
              {active.pred.toFixed(1)}%
            </span>
          </p>
          {active.ref !== null ? (
            <p className="flex items-baseline justify-between gap-3 text-[12px]">
              <span className="text-muted">reference</span>
              <span className="tnum font-mono font-semibold text-pvc">
                {active.ref.toFixed(1)}%
              </span>
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-4 px-3 pt-1 pb-2 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-4 rounded bg-accent" /> predicted burden
        </span>
        {showReference ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-4 rounded bg-pvc" /> reference burden
          </span>
        ) : null}
        <span className="text-faint">Hover or focus the chart to read a minute.</span>
      </div>
    </div>
  );
}
