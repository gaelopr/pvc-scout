"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useAnalysis } from "../app/analysis-provider";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  ListIcon,
  RefreshIcon,
  SearchIcon,
  UploadIcon,
} from "../ui/icons";
import { PageHeader } from "../ui/page-header";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Skeleton,
  StatusDot,
} from "../ui/primitives";
import { pct } from "@/lib/format";
import { burdenZone, type ZoneKey } from "@/lib/scout";
import type { RecordRow } from "@/lib/types";

type FilterKey = "all" | "unread" | "zero" | "high";

const ZONE_TONE: Record<ZoneKey, "neutral" | "accent" | "warn" | "danger"> = {
  none: "neutral",
  low: "accent",
  borderline: "warn",
  high: "danger",
};

export function RecordsView() {
  const router = useRouter();
  const {
    recordIndex,
    loadingIndex,
    metrics,
    runRecord,
    reviewed,
    resetReviewed,
  } = useAnalysis();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [starting, setStarting] = useState<string | null>(null);

  const rows = recordIndex?.rows ?? [];
  const pending = rows.filter((row) => !reviewed.includes(row.record));
  const next =
    [...pending].sort((a, b) => Number(a.record) - Number(b.record))[0] ?? null;
  const progress = rows.length > 0 ? Math.round(((rows.length - pending.length) / rows.length) * 100) : 0;

  const counts = useMemo(
    () => ({
      all: rows.length,
      unread: pending.length,
      zero: rows.filter((row) => row.burdenRefPct <= 0.05).length,
      high: rows.filter((row) => row.burdenPredPct >= 5).length,
    }),
    [rows, pending.length],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (filter === "unread" && reviewed.includes(row.record)) return false;
      if (filter === "zero" && row.burdenRefPct > 0.05) return false;
      if (filter === "high" && row.burdenPredPct < 5) return false;
      return !needle || row.record.includes(needle);
    });
    return [...filtered].sort((a, b) => {
      const readDiff =
        Number(reviewed.includes(a.record)) - Number(reviewed.includes(b.record));
      return readDiff !== 0 ? readDiff : Number(a.record) - Number(b.record);
    });
  }, [filter, query, reviewed, rows]);

  const analyse = async (row: RecordRow) => {
    setStarting(row.record);
    router.push(`/analyse?record=${row.record}`);
    await runRecord(row.record);
    setStarting(null);
  };

  return (
    <>
      <PageHeader
        eyebrow="Reading queue"
        title="22 held-out readings"
        description="A short queue, not a spreadsheet. Open a record, read the verdict, then close it — reviewed readings leave the queue."
        meta={
          <>
            <Badge tone="accent">
              <StatusDot /> {rows.length || "22"} records
            </Badge>
            <Badge tone={pending.length > 0 ? "warn" : "accent"}>
              {pending.length} to read
            </Badge>
            {metrics ? <Badge>{metrics.records.length} evaluated</Badge> : null}
          </>
        }
        actions={
          <Link href="/analyse?mode=upload">
            <Button variant="secondary" size="sm" icon={<UploadIcon size={14} />}>
              Upload an ECG
            </Button>
          </Link>
        }
      />

      {loadingIndex ? (
        <Skeleton className="mb-4 h-[92px] w-full rounded-[14px]" />
      ) : rows.length > 0 ? (
        <Card className="mb-4 overflow-hidden border-accent/20 bg-accent-soft/30">
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-surface text-accent">
              {pending.length > 0 ? <ListIcon size={18} /> : <CheckCircleIcon size={18} />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-ink">
                {pending.length > 0
                  ? `${pending.length} ${pending.length === 1 ? "reading" : "readings"} still open`
                  : "Queue clear — every reading is closed"}
              </p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                {pending.length > 0 && next
                  ? `Next up: record ${next.record}. Read it, then close the reading or export the report.`
                  : "Reviewed readings stay below so you can reopen any of them."}
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <div
                  className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-canvas"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={rows.length}
                  aria-valuenow={rows.length - pending.length}
                  aria-label="Readings reviewed"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-500"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <span className="tnum shrink-0 font-mono text-[11px] text-muted">
                  {rows.length - pending.length}/{rows.length} read
                </span>
              </div>
            </div>
            {next ? (
              <Button
                variant="primary"
                size="sm"
                loading={starting === next.record}
                onClick={() => void analyse(next)}
                iconRight={<ArrowRightIcon size={14} />}
              >
                Read record {next.record}
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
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
              { key: "unread", label: "To read", count: counts.unread },
              { key: "zero", label: "No PVCs", count: counts.zero },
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
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} className="h-[190px] rounded-[14px]" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState
            title="No record matches"
            body="Try another record id, or clear the filter to see the whole queue."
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
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((row) => {
            const zone = burdenZone(row.burdenPredPct);
            const read = reviewed.includes(row.record);
            const barWidth = Math.min((row.burdenPredPct / 30) * 100, 100);
            return (
              <button
                key={row.record}
                type="button"
                onClick={() => void analyse(row)}
                className={`group flex h-full flex-col rounded-[14px] border p-4 text-left transition ${
                  read
                    ? "border-line bg-raised/60 hover:border-line-strong"
                    : "border-line bg-surface hover:border-accent/40 hover:shadow-[0_8px_24px_-18px_rgba(11,18,32,0.5)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[14px] font-semibold text-ink">
                    Record {row.record}
                  </span>
                  {read ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-accent">
                      <CheckCircleIcon size={12} /> read
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
                      <StatusDot tone="warn" /> open
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-end justify-between gap-2">
                  <div>
                    <p
                      className="tnum font-mono text-[30px] leading-none font-semibold"
                      style={{ color: zone.color }}
                    >
                      {pct(row.burdenPredPct)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">predicted PVC burden</p>
                  </div>
                  <Badge tone={ZONE_TONE[zone.key]}>{zone.label}</Badge>
                </div>

                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-canvas">
                  <span
                    className="block h-full rounded-full"
                    style={{ width: `${barWidth}%`, backgroundColor: zone.color }}
                  />
                </div>

                <p className="mt-2 text-[11px] text-muted">
                  reference {pct(row.burdenRefPct)} · {row.pvcRef} PVCs in{" "}
                  {row.nBeats.toLocaleString()} beats
                </p>

                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
                  {row.record === "117" ? (
                    <Badge tone="warn">paced · read with care</Badge>
                  ) : null}
                  {row.record === "200" ? <Badge tone="accent">bigeminy</Badge> : null}
                  <span className="ml-auto inline-flex items-center gap-1 text-[11.5px] font-medium text-accent">
                    {starting === row.record ? "opening…" : read ? "Reopen" : "Read"}
                    <ArrowRightIcon size={12} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-[11.5px] text-muted">
        <p>
          Showing {visible.length} of {rows.length} records · unread readings come first.
        </p>
        {reviewed.length > 0 ? (
          <button
            type="button"
            onClick={() => resetReviewed()}
            className="inline-flex items-center gap-1.5 font-medium transition hover:text-ink"
          >
            <RefreshIcon size={12} /> Reset the queue
          </button>
        ) : null}
      </div>

      <p className="mt-3 px-1 text-[11.5px] leading-relaxed text-muted">
        Predicted numbers are recomputed when a record opens. The reference is the MIT-BIH
        cardiologist annotation — a low reading is not a guarantee of zero.
      </p>
    </>
  );
}
