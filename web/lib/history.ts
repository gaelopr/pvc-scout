import type { Analysis, HistoryRow, HistoryState } from "./types";
import { supabaseAdmin, supabaseConfigured } from "./supabase";

/** Persist one analysis. Never fails the request: history is a side effect. */
export async function recordAnalysis(analysis: Analysis): Promise<{ saved: boolean; error?: string }> {
  const client = supabaseAdmin();
  if (!client) return { saved: false, error: "Supabase is not configured." };

  const { error } = await client.from("analyses").insert({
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

  return error ? { saved: false, error: error.message } : { saved: true };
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
