import { pyPost } from "@/lib/pyapi";
import type { Strip } from "@/lib/types";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { analysisId?: unknown; startS?: unknown; spanS?: unknown; threshold?: unknown }
    | null;

  if (typeof body?.analysisId !== "string" || !body.analysisId) {
    return Response.json({ error: "Missing analysis id." }, { status: 400 });
  }

  const startS = Number(body.startS ?? 0);
  const spanS = Number(body.spanS ?? 12);
  const threshold = Number(body.threshold);

  try {
    const strip = await pyPost<Strip>("/strip", {
      analysis_id: body.analysisId,
      start_s: Number.isFinite(startS) ? Math.max(0, startS) : 0,
      span_s: Number.isFinite(spanS) ? Math.min(Math.max(spanS, 2), 60) : 12,
      // Only used when the service has to rebuild an evicted analysis.
      threshold:
        Number.isFinite(threshold) && threshold > 0 && threshold < 1 ? threshold : null,
    });
    return Response.json(strip);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
