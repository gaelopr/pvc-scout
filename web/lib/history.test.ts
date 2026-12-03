import { describe, expect, it } from "vitest";

import { analysisRowId, insertAnalysis } from "./history";
import type { Analysis } from "./types";

/**
 * A fake `analyses` table with the one property that matters here: `id` is the
 * primary key, so a second insert with the same id is rejected with 23505 exactly
 * as Postgres does.
 */
function fakeTable() {
  const rows = new Map<string, Record<string, unknown>>();
  const client = {
    from: (_table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        const id = String(row.id);
        if (rows.has(id)) {
          return {
            error: {
              code: "23505",
              message: 'duplicate key value violates unique constraint "analyses_pkey"',
            },
          };
        }
        rows.set(id, row);
        return { error: null };
      },
    }),
  };
  return { client, rows };
}

function analysis(overrides: Partial<Analysis> = {}): Analysis {
  return {
    id: "up-retry-e2e-0001",
    source: "upload",
    label: "Uploaded signal",
    record: null,
    fs: 360,
    durationS: 45,
    lead: "MLII",
    nBeats: 64,
    beatsDetected: 64,
    threshold: 0.015167,
    burdenPredPct: 35.94,
    burdenRefPct: null,
    beatsFlagged: 23,
    sensitivity: null,
    ppv: null,
    detection: null,
    timeline: [],
    strip: { startS: 0, spanS: 10, fs: 360, signal: [], beats: [] },
    flagged: [],
    flaggedTotal: 0,
    reliability: {
      level: "ok",
      scoring: "reported",
      gates: [],
      templateShift: null,
      burdenCi95: [27.4, 36.0],
      quality: null,
    },
    ...overrides,
  };
}

describe("analysis history", () => {
  it("stores a retried analysis once, not twice", async () => {
    const { client, rows } = fakeTable();
    const run = analysis();

    const first = await insertAnalysis(client, run);
    // The retry sees the exact same payload, as it does after a cold-start retry.
    const retry = await insertAnalysis(client, analysis());

    expect(first).toEqual({ saved: true });
    expect(retry).toEqual({ saved: true, deduplicated: true });
    expect(rows.size).toBe(1);
    expect([...rows.values()][0]).toMatchObject({
      source: "upload",
      n_beats: 64,
      beats_flagged: 23,
      burden_pred_pct: 35.94,
    });
  });

  it("keeps separate runs at a different threshold or with different counts", async () => {
    const { client, rows } = fakeTable();

    await insertAnalysis(client, analysis());
    await insertAnalysis(client, analysis({ threshold: 0.05 }));
    await insertAnalysis(client, analysis({ beatsFlagged: 24, burdenPredPct: 37.5 }));
    // Thresholds that differ below six decimals used to collapse on a rounded key.
    await insertAnalysis(client, analysis({ threshold: 0.0512341 }));
    await insertAnalysis(client, analysis({ threshold: 0.0512344 }));

    expect(rows.size).toBe(5);
  });

  it("keeps two uploads of different files apart even if the numbers match", async () => {
    const { client, rows } = fakeTable();

    await insertAnalysis(client, analysis({ id: "up-file-one" }));
    await insertAnalysis(client, analysis({ id: "up-file-two" }));

    expect(rows.size).toBe(2);
  });

  it("gives the row a uuid the database accepts, stable across calls", () => {
    const id = analysisRowId(analysis());
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(analysisRowId(analysis())).toBe(id);
    expect(analysisRowId(analysis({ nBeats: 65 }))).not.toBe(id);
  });

  it("reports a real database error instead of calling it a duplicate", async () => {
    const client = {
      from: (_table: string) => ({
        insert: async () => ({ error: { code: "42501", message: "permission denied" } }),
      }),
    };

    await expect(insertAnalysis(client, analysis())).resolves.toEqual({
      saved: false,
      error: "permission denied",
    });
  });
});
