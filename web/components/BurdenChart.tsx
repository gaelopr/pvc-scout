import type { TimelinePoint } from "@/lib/types";

const W = 1000;
const H = 230;
const PAD = { top: 16, right: 16, bottom: 30, left: 40 };

export default function BurdenChart({
  points,
  showReference,
}: {
  points: TimelinePoint[];
  showReference: boolean;
}) {
  if (points.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-[13px] text-muted">
        No beats to plot for this selection.
      </p>
    );
  }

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

  const predPath = path("pred");
  const areaPath = `${predPath} L${sx(xMax).toFixed(1)},${sy(0).toFixed(1)} L${sx(xMin).toFixed(1)},${sy(0).toFixed(1)} Z`;

  const yTicks = [0, yMax / 2, yMax];
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => xMin + f * (xMax - xMin));

  return (
    <div className="px-2 pb-1 pt-3">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="PVC burden per minute of recording, predicted versus reference"
      >
        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={sy(tick)}
              y2={sy(tick)}
              stroke="#e4e9f0"
              strokeWidth={1}
            />
            <text x={PAD.left - 8} y={sy(tick) + 3.5} textAnchor="end" fontSize={10} fill="#64748b">
              {tick.toFixed(tick % 1 === 0 ? 0 : 1)}%
            </text>
          </g>
        ))}

        <path d={areaPath} fill="#0f766e" opacity={0.09} />

        {showReference ? (
          <path d={path("ref")} fill="none" stroke="#d64545" strokeWidth={1.6} opacity={0.85} />
        ) : null}
        <path d={predPath} fill="none" stroke="#0f766e" strokeWidth={1.9} />

        {xTicks.map((tick, index) => (
          <text
            key={`x-${index}`}
            x={sx(tick)}
            y={H - 9}
            textAnchor={index === 0 ? "start" : index === xTicks.length - 1 ? "end" : "middle"}
            fontSize={10}
            fill="#64748b"
          >
            {tick.toFixed(0)} min
          </text>
        ))}
      </svg>

      <div className="flex flex-wrap items-center gap-4 px-3 pb-2 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-4 rounded bg-teal" /> predicted burden
        </span>
        {showReference ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-4 rounded bg-pvc" /> reference burden
          </span>
        ) : null}
        <span>share of beats per minute, computed live</span>
      </div>
    </div>
  );
}
