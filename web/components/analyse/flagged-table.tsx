"use client";

import { useEffect, useMemo, useState } from "react";
import type { FlaggedBeat } from "@/lib/types";
import { useToast } from "../ui/toast";
import { ChevronDownIcon, DownloadIcon, SearchIcon } from "../ui/icons";
import { Badge, Button, Input, Select } from "../ui/primitives";

type SortKey = "t" | "p" | "qrsMs";
const PAGE_SIZE = 20;

function isPvc(beat: FlaggedBeat): boolean {
  return beat.ref === "V" || beat.ref === "E";
}

function downloadCsv(rows: FlaggedBeat[], filename: string) {
  const header =
    "time_s,probability,reference,rr_prev_ms,rr_ratio_prev,qrs_width_ms,what_is_unusual";
  const lines = rows.map((beat) =>
    [
      beat.t,
      beat.p,
      beat.ref ?? "",
      beat.rrPrevMs ?? "",
      beat.rrRatio ?? "",
      beat.qrsMs ?? "",
      `"${beat.reasons
        .map((reason) => `${reason.label} ${reason.direction}`)
        .join("; ")}"`,
    ].join(","),
  );
  const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function FlaggedTable({
  beats,
  total,
  filename,
}: {
  beats: FlaggedBeat[];
  total: number;
  filename: string;
}) {
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "p",
    dir: "desc",
  });
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [query, filter, sort]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = beats.filter((beat) => {
      if (filter === "pvc" && !isPvc(beat)) return false;
      if (filter === "false-alarm" && (isPvc(beat) || beat.ref === null)) return false;
      if (!needle) return true;
      return (
        beat.t.toFixed(2).includes(needle) ||
        (beat.ref ?? "").toLowerCase().includes(needle)
      );
    });
    return [...filtered].sort((a, b) => {
      const left = a[sort.key] ?? (sort.dir === "asc" ? Infinity : -Infinity);
      const right = b[sort.key] ?? (sort.dir === "asc" ? Infinity : -Infinity);
      return sort.dir === "asc"
        ? Number(left) - Number(right)
        : Number(right) - Number(left);
    });
  }, [beats, filter, query, sort]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  const toggleSort = (key: SortKey) =>
    setSort((previous) =>
      previous.key === key
        ? { key, dir: previous.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "desc" },
    );

  const sortIndicator = (key: SortKey) => (
    <span className={`transition ${sort.key === key ? "text-ink" : "text-faint"}`}>
      <ChevronDownIcon
        size={12}
        className={sort.key === key && sort.dir === "asc" ? "rotate-180" : ""}
      />
    </span>
  );

  const header = (label: string, key: SortKey, align: "left" | "right" = "right") => (
    <th className={`px-3 py-2 font-medium ${align === "left" ? "text-left" : "text-right"}`}>
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={`inline-flex items-center gap-1 hover:text-ink ${align === "right" ? "flex-row-reverse" : ""}`}
      >
        {label}
        {sortIndicator(key)}
      </button>
    </th>
  );

  return (
    <div>
      <div className="flex flex-col gap-2 border-b border-line px-4 py-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-[160px] flex-1">
          <SearchIcon size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by time or reference symbol"
            aria-label="Filter flagged beats"
            className="h-8 pl-8 text-[12.5px]"
          />
        </div>
        <div className="w-full sm:w-[168px]">
          <Select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            aria-label="Filter by reference label"
            className="h-8 text-[12.5px]"
          >
            <option value="all">All flagged beats</option>
            <option value="pvc">Reference PVCs only</option>
            <option value="false-alarm">Not a PVC (false alarms)</option>
          </Select>
        </div>
        <Button
          size="sm"
          variant="secondary"
          icon={<DownloadIcon size={14} />}
          onClick={() => {
            downloadCsv(rows, filename);
            toast(`${rows.length} rows exported`, { description: filename, tone: "success" });
          }}
        >
          Export CSV
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-[12.5px] text-muted">
          No flagged beat matches this filter.
        </p>
      ) : (
        <>
          <div className="scroll-thin max-h-[360px] overflow-auto">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead className="sticky top-0 z-10 bg-canvas text-[10.5px] tracking-[0.06em] text-muted uppercase">
                <tr>
                  {header("Time", "t")}
                  <th className="px-3 py-2 text-right font-medium">Probability</th>
                  <th className="px-3 py-2 text-left font-medium">What is unusual</th>
                  <th className="px-3 py-2 text-left font-medium">Reference</th>
                  <th className="px-3 py-2 text-right font-medium">RR prev</th>
                  <th className="px-3 py-2 text-right font-medium">RR / median</th>
                  {header("QRS width", "qrsMs")}
                </tr>
              </thead>
              <tbody>
                {current.map((beat) => (
                  <tr
                    key={`${beat.t}-${beat.p}`}
                    className="border-t border-line/70 transition hover:bg-raised"
                  >
                    <td className="tnum px-3 py-1.5 font-mono text-[11.5px] text-ink-2">
                      {beat.t.toFixed(2)} s
                    </td>
                    <td className="tnum px-3 py-1.5 text-right font-mono text-[12px]">
                      {beat.p.toFixed(3)}
                    </td>
                    <td className="px-3 py-1.5 text-[11px] text-muted">
                      <span
                        className="line-clamp-1"
                        title={beat.reasons.map((reason) => reason.label).join(" · ")}
                      >
                        {beat.reasons.length === 0
                          ? "—"
                          : beat.reasons
                              .slice(0, 2)
                              .map((reason) => reason.label)
                              .join(" · ")}
                      </span>
                    </td>
                    <td className="px-3 py-1.5">
                      {beat.ref ? (
                        <Badge tone={isPvc(beat) ? "danger" : "neutral"}>
                          <span className="font-mono">{beat.ref}</span>
                        </Badge>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className="tnum px-3 py-1.5 text-right text-ink-2">
                      {beat.rrPrevMs === null ? "—" : `${beat.rrPrevMs.toFixed(0)} ms`}
                    </td>
                    <td className="tnum px-3 py-1.5 text-right text-ink-2">
                      {beat.rrRatio === null ? "—" : beat.rrRatio.toFixed(2)}
                    </td>
                    <td className="tnum px-3 py-1.5 text-right text-ink-2">
                      {beat.qrsMs === null ? "—" : `${beat.qrsMs.toFixed(0)} ms`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-[11.5px] text-muted">
            <p>
              {total > beats.length
                ? `First ${beats.length} of ${total.toLocaleString()} flagged beats are available.`
                : `${rows.length.toLocaleString()} matching beat${rows.length === 1 ? "" : "s"}.`}
            </p>
            <div className="flex items-center gap-2">
              <span className="tnum">
                {page + 1} / {pageCount}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page === 0}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
              >
                Prev
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= pageCount - 1}
                onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
