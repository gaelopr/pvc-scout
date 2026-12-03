import { createHash } from "node:crypto";

import type { Analysis, HistoryRow, HistoryState } from "./types";
import { supabaseAdmin, supabaseConfigured } from "./supabase";

/**
 * The row id is derived from the run itself, so the same analysis always maps to
 * the same primary key: a retried upload (cold start, a 502 after the insert) hits
 * the unique constraint instead of adding a second row. It does not need an extra
 * column or a migration — `analyses.id` is already the primary key.
 */
export function analysisRowId(analysis: Analysis): string {
  const key = [
    analysis.id,
    analysis.threshold.toFixed(6),
    analysis.nBeats,
    analysis.beatsFlagged,
    analysis.burdenPredPct ?? "null",
    analysis.durationS,
  ].join("|");
  const hash = createHash("sha1").update(`pvc-scout:analysis:v1:${key}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

type RowError = { code?: string; message: string } | null;
type RowInserter = {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: RowError }>;
  };
};

/**
 * Insert one run with its derived id. A duplicate primary key means an earlier
 * attempt already stored this exact run, which is a success, not an error.
 */
export async function insertAnalysis(
  client: RowInserter,
  analysis: Analysis,
): Promise<{ saved: boolean; deduplicated?: boolean; error?: string }> {
  const { error } = await client.from("analyses").insert({
    id: analysisRowId(analysis),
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
  });

  if (!error) return { saved: true };
  // 23505 = unique_violation: this run is already in history.
  if (error.code === "23505") return { saved: true, deduplicated: true };
  return { saved: false, error: error.message };
}

/** Persist one analysis. Never fails the request: history is a side effect. */
export async function recordAnalysis(
  analysis: Analysis,
): Promise<{ saved: boolean; deduplicated?: boolean; error?: string }> {
  const client = supabaseAdmin();
  if (!client) return { saved: false, error: "Supabase is not configured." };
  return insertAnalysis(client as unknown as RowInserter, analysis);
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
