"use client";

import type { FlaggedBeat } from "@/lib/types";

function downloadCsv(beats: FlaggedBeat[], filename: string) {
  const header = "time_s,probability,reference,rr_prev_ms,rr_ratio_prev,qrs_width_ms";
  const rows = beats.map((beat) =>
    [beat.t, beat.p, beat.ref ?? "", beat.rrPrevMs ?? "", beat.rrRatio ?? "", beat.qrsMs ?? ""].join(
      ",",
    ),
  );
  const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function FlaggedTable({
  beats,
  filename,
  total,
}: {
  beats: FlaggedBeat[];
  filename: string;
  total: number;
}) {
  if (beats.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-[13px] text-muted">
        No beat in this signal crossed the threshold.
      </p>
    );
  }

  return (
    <div>
      <div className="max-h-[340px] overflow-auto">
        <table className="w-full border-collapse text-left text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-canvas text-[11px] tracking-wide text-muted uppercase">
            <tr>
              <th className="px-5 py-2 font-medium">Time</th>
              <th className="px-3 py-2 text-right font-medium">Probability</th>
              <th className="px-3 py-2 font-medium">Reference</th>
              <th className="px-3 py-2 text-right font-medium">RR prev</th>
              <th className="px-3 py-2 text-right font-medium">RR / median</th>
              <th className="px-5 py-2 text-right font-medium">QRS width</th>
            </tr>
          </thead>
          <tbody>
            {beats.map((beat) => (
              <tr key={`${beat.t}-${beat.p}`} className="border-t border-line/70 hover:bg-canvas">
                <td className="tnum px-5 py-1.5 font-mono text-[12px] text-ink-2">
                  {beat.t.toFixed(2)} s
                </td>
                <td className="tnum px-3 py-1.5 text-right font-mono text-[12px]">
                  {beat.p.toFixed(3)}
                </td>
                <td className="px-3 py-1.5">
                  <span
                    className={`inline-flex min-w-6 justify-center rounded px-1.5 py-0.5 font-mono text-[11.5px] ${
                      beat.ref === "V" || beat.ref === "E"
                        ? "bg-pvc/10 text-pvc"
                        : beat.ref
                          ? "bg-canvas text-ink-2"
                          : "text-muted"
                    }`}
                  >
                    {beat.ref ?? "—"}
                  </span>
                </td>
                <td className="tnum px-3 py-1.5 text-right text-ink-2">
                  {beat.rrPrevMs === null ? "—" : `${beat.rrPrevMs.toFixed(0)} ms`}
                </td>
                <td className="tnum px-3 py-1.5 text-right text-ink-2">
                  {beat.rrRatio === null ? "—" : beat.rrRatio.toFixed(2)}
                </td>
                <td className="tnum px-5 py-1.5 text-right text-ink-2">
                  {beat.qrsMs === null ? "—" : `${beat.qrsMs.toFixed(0)} ms`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
        <p className="text-[12px] text-muted">
          {total > beats.length
            ? `Showing the first ${beats.length} of ${total.toLocaleString()} flagged beats; the CSV has the same ${beats.length}.`
            : `${beats.length.toLocaleString()} flagged beat${beats.length === 1 ? "" : "s"}, highest probability first.`}
        </p>
        <button
          type="button"
          onClick={() => downloadCsv(beats, filename)}
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] font-medium text-ink-2 transition hover:border-teal/40 hover:text-teal"
        >
          Download CSV
        </button>
      </div>
    </div>
  );
}
