import { pyPost } from "@/lib/pyapi";
import type { CohortResult } from "@/lib/types";

/**
 * Re-scores the held-out records at a chosen threshold. The inference service
 * owns the arithmetic; this handler only validates the shape of the request.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { threshold?: unknown; records?: unknown }
    | null;

  const threshold =
    typeof body?.threshold === "number" && body.threshold > 0 && body.threshold < 1
      ? body.threshold
      : null;

  let records: string[] | null = null;
  if (Array.isArray(body?.records)) {
    const ids = body.records.filter(
      (item): item is string => typeof item === "string" && /^\d{3}$/.test(item),
    );
    if (ids.length === 0) {
      return Response.json({ error: "No valid record ids were selected." }, { status: 400 });
    }
    records = ids.slice(0, 48);
  }

  try {
    return Response.json(await pyPost<CohortResult>("/cohort", { records, threshold }));
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
