import { createHash } from "node:crypto";

import type { Analysis, HistoryRow, HistoryState } from "./types";
import { supabaseAdmin, supabaseConfigured } from "./supabase";

export type HistoryWrite = { saved: boolean; deduplicated?: boolean; error?: string };

/** The columns of one stored run; the id is derived from exactly these values. */
function analysisRow(analysis: Analysis): Record<string, unknown> {
  return {
    source: analysis.source,
    label: analysis.label,
    record: analysis.record,
    threshold: analysis.threshold,
    n_beats: analysis.nBeats,
    beats_flagged: analysis.beatsFlagged,
    burden_pred_pct: analysis.burdenPredPct,
    burden_ref_pct: analysis.burdenRefPct,
    sensitivity: analysis.sensitivity,
    ppv: analysis.ppv,
    duration_s: analysis.durationS,
  };
}

/**
 * The row id, derived from the run itself, so the same analysis always maps to the
 * same primary key: a retried request (cold start, a 502 after the insert) hits the
 * unique constraint instead of adding a second row. `analyses.id` is already the
 * primary key, so this needs no extra column and no migration.
 *
 * The analysis id is hashed alongside the stored columns: uploads get a fresh id per
 * attempt, so two different files that happen to produce the same numbers stay two
 * rows. JSON keeps full double precision, so two nearby thresholds do not collapse.
 */
export function analysisRowId(analysis: Analysis): string {
  const hash = createHash("sha1")
    .update(JSON.stringify([analysis.id, analysisRow(analysis)]))
    .digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

type RowError = { code?: string; message: string } | null;
type HistoryClient = {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: RowError }>;
  };
};

/**
 * Insert one run with its derived id. A duplicate primary key means an earlier
 * attempt already stored this exact run, which is a success, not an error. It is
 * the only unique constraint on the table, so 23505 can only mean that.
 */
export async function insertAnalysis(
  client: HistoryClient,
  analysis: Analysis,
): Promise<HistoryWrite> {
  const { error } = await client
    .from("analyses")
    .insert({ id: analysisRowId(analysis), ...analysisRow(analysis) });

  if (!error) return { saved: true };
  // 23505 = unique_violation: this run is already in history.
  if (error.code === "23505") return { saved: true, deduplicated: true };
  return { saved: false, error: error.message };
}

/** Persist one analysis. Never fails the request: history is a side effect. */
export async function recordAnalysis(analysis: Analysis): Promise<HistoryWrite> {
  const client = supabaseAdmin();
  if (!client) return { saved: false, error: "Supabase is not configured." };
  return insertAnalysis(client as unknown as HistoryClient, analysis);
}

export async function listAnalyses(limit = 8): Promise<HistoryState> {
  if (!supabaseConfigured()) return { configured: false, rows: [] };
  const client = supabaseAdmin();
  if (!client) return { configured: false, rows: [] };

  const { data, error } = await client
    .from("analyses")
    .select(
      "id,created_at,source,label,record,threshold,burden_pred_pct,burden_ref_pct,n_beats,beats_flagged",
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return { configured: true, rows: [], error: error.message };

  const rows: HistoryRow[] = (data ?? []).map((row) => ({
    id: row.id as string,
    createdAt: row.created_at as string,
    source: row.source as HistoryRow["source"],
    label: row.label as string,
    record: (row.record as string | null) ?? null,
    threshold: Number(row.threshold),
    burdenPredPct: row.burden_pred_pct === null ? null : Number(row.burden_pred_pct),
    burdenRefPct: row.burden_ref_pct === null ? null : Number(row.burden_ref_pct),
    nBeats: Number(row.n_beats),
    beatsFlagged: Number(row.beats_flagged),
  }));

  return { configured: true, rows };
}
