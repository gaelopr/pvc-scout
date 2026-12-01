import type { Strip } from "@/lib/types";

const W = 1000;
const H = 260;
const PAD = { top: 16, right: 14, bottom: 26, left: 48 };

function markColor(beat: Strip["beats"][number]): { color: string; label: string } {
  if (beat.ref === 1) {
    return beat.flagged
      ? { color: "#d64545", label: "PVC · true positive" }
      : { color: "#8e44ad", label: "missed PVC" };
  }
  if (beat.flagged) {
    return beat.ref === 0
      ? { color: "#e08a1e", label: "false alarm" }
      : { color: "#d64545", label: "flagged PVC" };
  }
  return { color: "#cbd5e1", label: "normal" };
}

export default function EcgStripView({ strip }: { strip: Strip }) {
  const signal = strip.signal;
  if (signal.length < 2) {
    return <p className="px-5 py-10 text-center text-[13px] text-muted">No samples in this window.</p>;
  }

  const sorted = [...signal].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.005)];
  const hi = sorted[Math.floor(sorted.length * 0.995)];
  const spread = Math.max(hi - lo, 0.1);
  const yMin = lo - spread * 0.15;
  const yMax = hi + spread * 0.15;

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const sx = (t: number) => PAD.left + ((t - strip.startS) / strip.spanS) * plotW;
  const sy = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * plotH;

  const stride = Math.max(1, Math.floor(signal.length / 2200));
  const segments: string[] = [];
  for (let i = 0; i < signal.length; i += stride) {
    const x = PAD.left + (i / Math.max(signal.length - 1, 1)) * plotW;
    segments.push(`${segments.length ? "L" : "M"}${x.toFixed(1)},${sy(signal[i]).toFixed(1)}`);
  }

  const seen = new Set<string>();
  const legend = strip.beats
    .map(markColor)
    .filter(({ label }) => (seen.has(label) ? false : (seen.add(label), true)));

  return (
    <div className="px-2 pt-2 pb-1">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Filtered ECG, ${strip.spanS.toFixed(0)} seconds starting at ${(strip.startS / 60).toFixed(1)} minutes`}
      >
        {[-spread / 2, 0, spread / 2].map((tick) => (
          <line
            key={`grid-${tick}`}
            x1={PAD.left}
            x2={W - PAD.right}
            y1={sy(tick)}
            y2={sy(tick)}
            stroke="#eef2f6"
            strokeWidth={1}
          />
        ))}

        {strip.beats.map((beat) => {
          const { color } = markColor(beat);
          return (
            <line
              key={`beat-${beat.t}`}
              x1={sx(beat.t)}
              x2={sx(beat.t)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke={color}
              strokeWidth={beat.flagged || beat.ref === 1 ? 1.2 : 0.8}
              opacity={beat.flagged || beat.ref === 1 ? 0.85 : 0.45}
            />
          );
        })}

        <path d={segments.join(" ")} fill="none" stroke="#22303f" strokeWidth={0.9} />

        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={H - PAD.bottom}
          y2={H - PAD.bottom}
          stroke="#e4e9f0"
        />
        <text x={PAD.left - 8} y={sy(hi) + 3} textAnchor="end" fontSize={10} fill="#64748b">
          {hi.toFixed(2)}
        </text>
        <text
          x={PAD.left - 8}
          y={sy((hi + lo) / 2) + 3}
          textAnchor="end"
          fontSize={10}
          fill="#64748b"
        >
          {((hi + lo) / 2).toFixed(2)}
        </text>
        <text x={PAD.left - 8} y={sy(lo) + 3} textAnchor="end" fontSize={10} fill="#64748b">
          {lo.toFixed(2)}
        </text>
        <text x={PAD.left - 8} y={PAD.top - 4} textAnchor="end" fontSize={9} fill="#94a3b8">
          mV
        </text>
        <text x={W - PAD.right} y={H - 8} textAnchor="end" fontSize={10} fill="#64748b">
          t = {strip.startS.toFixed(0)} s → {(strip.startS + strip.spanS).toFixed(0)} s
        </text>
      </svg>

      <div className="flex flex-wrap items-center gap-4 px-3 pb-2 text-[11.5px] text-muted">
        {legend.map(({ color, label }) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className="h-3 w-[2px] rounded" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
