import { pyPost } from "@/lib/pyapi";
import type { Strip } from "@/lib/types";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { analysisId?: unknown; startS?: unknown; spanS?: unknown }
    | null;

  if (typeof body?.analysisId !== "string" || !body.analysisId) {
    return Response.json({ error: "Missing analysis id." }, { status: 400 });
  }

  const startS = Number(body.startS ?? 0);
  const spanS = Number(body.spanS ?? 12);

  try {
    const strip = await pyPost<Strip>("/strip", {
      analysis_id: body.analysisId,
      start_s: Number.isFinite(startS) ? Math.max(0, startS) : 0,
      span_s: Number.isFinite(spanS) ? Math.min(Math.max(spanS, 2), 60) : 12,
    });
    return Response.json(strip);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
