"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAnalysis } from "../app/analysis-provider";
import { ArrowRightIcon, ListIcon } from "../ui/icons";
import { Button, Card } from "../ui/primitives";

/**
 * The trigger the core loop was missing: a standing queue of readings that are
 * still open. It names the next record instead of asking the user to browse, and
 * it disappears on its own when the queue is empty.
 */
export function PendingQueue() {
  const router = useRouter();
  const { recordIndex, loadingIndex, reviewed, runRecord } = useAnalysis();
  const [starting, setStarting] = useState<string | null>(null);

  const rows = recordIndex?.rows ?? [];
  if (loadingIndex || rows.length === 0) return null;

  const pending = rows
    .filter((row) => !reviewed.includes(row.record))
    .sort((a, b) => Number(a.record) - Number(b.record));
  if (pending.length === 0) return null;

  const next = pending[0];
  const read = rows.length - pending.length;
  const percent = Math.round((read / rows.length) * 100);

  const open = async (record: string) => {
    setStarting(record);
    router.push(`/analyse?record=${record}`);
    await runRecord(record);
    setStarting(null);
  };

  return (
    <Card className="mt-5 overflow-hidden border-accent/20 bg-accent-soft/30">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-surface text-accent">
          <ListIcon size={18} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-ink">
            Record {next.record} is waiting in your queue
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
            {pending.length} of {rows.length} readings still open. Open it, read the verdict,
            then close it or export the report.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <div
              className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-canvas"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={rows.length}
              aria-valuenow={read}
              aria-label="Readings reviewed"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500"
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="tnum shrink-0 font-mono text-[11px] text-muted">
              {read}/{rows.length} read
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/records"
            className="text-[12px] font-medium text-ink-2 transition hover:text-ink"
          >
            See queue
          </Link>
          <Button
            size="sm"
            variant="primary"
            loading={starting === next.record}
            onClick={() => void open(next.record)}
            iconRight={<ArrowRightIcon size={14} />}
          >
            Read record {next.record}
          </Button>
        </div>
      </div>
    </Card>
  );
}
