"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useAnalysis } from "../app/analysis-provider";
import { ArrowRightIcon, ChevronDownIcon, SearchIcon } from "../ui/icons";
import { PageHeader } from "../ui/page-header";
import { Badge, Button, Card, EmptyState, Input, Skeleton, StatusDot } from "../ui/primitives";
import { num, pct, signed } from "@/lib/format";
import { burdenZone } from "@/lib/scout";
import type { RecordRow } from "@/lib/types";

type SortKey = "record" | "burdenRefPct" | "burdenPredPct" | "burdenErrPp" | "pvcRef";

export function RecordsView() {
  const router = useRouter();
  const { recordIndex, loadingIndex, metrics, runRecord } = useAnalysis();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "zero" | "low" | "high">("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "record",
    dir: "asc",
  });
  const [starting, setStarting] = useState<string | null>(null);

  const rows = useMemo(() => {
    const all = recordIndex?.rows ?? [];
    const needle = query.trim().toLowerCase();
    const filtered = all.filter((row) => {
      if (filter === "zero" && row.burdenRefPct > 0.05) return false;
      if (filter === "low" && !(row.burdenPredPct > 0 && row.burdenPredPct < 5)) return false;
      if (filter === "high" && row.burdenPredPct < 5) return false;
      return !needle || row.record.includes(needle);
    });
    return [...filtered].sort((a, b) => {
      if (sort.key === "record") {
        const diff = Number(a.record) - Number(b.record);
        return sort.dir === "asc" ? diff : -diff;
      }
      const diff = a[sort.key] - b[sort.key];
      return sort.dir === "asc" ? diff : -diff;
    });
  }, [filter, query, recordIndex?.rows, sort]);

  const totals = useMemo(() => {
    const all = recordIndex?.rows ?? [];
    if (all.length === 0) return null;
    const withPvc = all.filter((row) => row.pvcRef > 0);
    const errors = all.map((row) => Math.abs(row.burdenErrPp)).sort((a, b) => a - b);
    return {
      count: all.length,
      withPvc: withPvc.length,
      medianError: errors[Math.floor(errors.length / 2)],
      worst: all.slice().sort((a, b) => Math.abs(b.burdenErrPp) - Math.abs(a.burdenErrPp))[0],
    };
  }, [recordIndex?.rows]);

  const counts = useMemo(() => {
    const all = recordIndex?.rows ?? [];
    return {
      all: all.length,
      zero: all.filter((row) => row.burdenRefPct <= 0.05).length,
      low: all.filter((row) => row.burdenPredPct > 0 && row.burdenPredPct < 5).length,
      high: all.filter((row) => row.burdenPredPct >= 5).length,
    };
  }, [recordIndex?.rows]);

  const analyse = async (row: RecordRow) => {
    setStarting(row.record);
    router.push(`/analyse?record=${row.record}`);
    await runRecord(row.record);
    setStarting(null);
  };

  const toggleSort = (key: SortKey) =>
    setSort((previous) =>
      previous.key === key
        ? { key, dir: previous.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "record" ? "asc" : "desc" },
    );

  const sortableHeader = (label: string, key: SortKey, align: "left" | "right" = "right") => (
    <th className={`px-3 py-2 font-medium ${align === "left" ? "text-left" : "text-right"}`}>
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={`inline-flex items-center gap-1 hover:text-ink ${align === "right" ? "flex-row-reverse" : ""}`}
      >
        {label}
        <ChevronDownIcon
          size={12}
          className={`${sort.key === key ? "text-ink" : "text-faint"} ${
            sort.key === key && sort.dir === "asc" ? "rotate-180" : ""
          }`}
        />
      </button>
    </th>
  );

  return (
    <>
      <PageHeader
        eyebrow="Records"
        title="The 22 held-out patients"
        description="Every record the model was scored on. Sort, filter and open any record to inspect its beats — the same pipeline, not a replay of stored numbers."
        meta={
          totals ? (
            <>
              <Badge tone="accent">
                <StatusDot /> {totals.count} records
              </Badge>
              <Badge>{totals.withPvc} with PVCs</Badge>
              <Badge>median |error| {totals.medianError.toFixed(1)} pp</Badge>
              {metrics ? <Badge>threshold {metrics.threshold.toFixed(4)}</Badge> : null}
            </>
          ) : null
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <div className="relative min-w-[180px] flex-1">
            <SearchIcon size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search record id"
              aria-label="Search record id"
              className="h-8 pl-8 text-[12.5px]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { key: "all", label: "All", count: counts.all },
                { key: "zero", label: "No PVCs", count: counts.zero },
                { key: "low", label: "Under 5%", count: counts.low },
                { key: "high", label: "5% and up", count: counts.high },
              ] as const
            ).map((chip) => {
              const active = filter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(chip.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-muted hover:text-ink"
                  }`}
                >
                  {chip.label}
                  <span
                    className={`tnum font-mono text-[10.5px] ${active ? "text-accent" : "text-faint"}`}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {loadingIndex ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2, 3, 4].map((index) => (
              <Skeleton key={index} className="h-9 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No record matches"
            body="Try another record id, or clear the filter to see all 22 held-out records."
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-[12.5px]">
              <thead className="bg-canvas text-[10.5px] tracking-[0.06em] text-muted uppercase">
                <tr>
                  {sortableHeader("Record", "record", "left")}
                  <th className="px-3 py-2 text-right font-medium">Beats</th>
                  <th className="px-3 py-2 text-right font-medium">Reference PVCs</th>
                  <th className="px-3 py-2 text-right font-medium">Flagged</th>
                  {sortableHeader("Ref burden", "burdenRefPct")}
                  {sortableHeader("Predicted", "burdenPredPct")}
                  {sortableHeader("Error", "burdenErrPp")}
                  <th className="px-3 py-2 text-right font-medium">Sensitivity</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const largeError = Math.abs(row.burdenErrPp) >= 2;
                  const zone = burdenZone(row.burdenPredPct);
                  return (
                    <tr
                      key={row.record}
                      onClick={() => void analyse(row)}
                      className="group cursor-pointer border-t border-line/70 transition hover:bg-raised"
                    >
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center gap-2">
                          <span className="font-mono text-[12px] font-semibold text-ink">
                            {row.record}
                          </span>
                          {row.record === "117" ? (
                            <Badge tone="warn">paced</Badge>
                          ) : row.record === "200" ? (
                            <Badge tone="accent">bigeminy</Badge>
                          ) : null}
                        </span>
                      </td>
                      <td className="tnum px-3 py-2 text-right text-ink-2">
                        {row.nBeats.toLocaleString()}
                      </td>
                      <td className="tnum px-3 py-2 text-right text-ink-2">{row.pvcRef}</td>
                      <td className="tnum px-3 py-2 text-right text-ink-2">{row.pvcPred}</td>
                      <td className="tnum px-3 py-2 text-right">{pct(row.burdenRefPct)}</td>
                      <td className="tnum px-3 py-2 text-right font-semibold text-accent">
                        <span className="inline-flex flex-col items-end gap-1">
                          {pct(row.burdenPredPct)}
                          <span className="h-1 w-14 overflow-hidden rounded-full bg-canvas">
                            <span
                              className="block h-full rounded-full"
                              style={{
                                width: `${Math.min((row.burdenPredPct / 30) * 100, 100)}%`,
                                backgroundColor: zone.color,
                              }}
                            />
                          </span>
                        </span>
                      </td>
                      <td
                        className={`tnum px-3 py-2 text-right ${largeError ? "font-medium text-pvc" : "text-ink-2"}`}
                      >
                        {signed(row.burdenErrPp)}
                      </td>
                      <td className="tnum px-3 py-2 text-right text-ink-2">
                        {num(row.sensitivity, 2)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent opacity-0 transition group-hover:opacity-100">
                          {starting === row.record ? "opening…" : "Analyse"}
                          <ArrowRightIcon size={12} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-[11.5px] text-muted">
          <p>
            Showing {rows.length} of {recordIndex?.rows.length ?? 0} records · click a row to run
            the pipeline on it.
          </p>
          {totals?.worst ? (
            <p>
              Largest burden error: record {totals.worst.record} ({signed(totals.worst.burdenErrPp)}{" "}
              pp)
            </p>
          ) : null}
        </div>
      </Card>

      <p className="mt-4 px-1 text-[11.5px] leading-relaxed text-muted">
        Reference burdens come from the MIT-BIH cardiologist annotations; predicted burdens are the
        held-out results in <span className="font-mono">reports/per_record_test.csv</span>. Opening a
        record recomputes everything live, so small differences with the stored table reflect the
        classifier running on detected rather than annotated peaks.
      </p>
    </>
  );
}
