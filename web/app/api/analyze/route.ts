import { recordAnalysis } from "@/lib/history";
import { pyPost } from "@/lib/pyapi";
import type { Analysis } from "@/lib/types";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { record?: unknown; threshold?: unknown }
    | null;

  const record = typeof body?.record === "string" ? body.record.trim() : "";
  if (!/^\d{3}$/.test(record)) {
    return Response.json({ error: "Pick a three-digit MIT-BIH record id." }, { status: 400 });
  }

  const threshold =
    typeof body?.threshold === "number" && body.threshold > 0 && body.threshold < 1
      ? body.threshold
      : null;

  try {
    const analysis = await pyPost<Analysis>("/analyze", { record, threshold });
    const history = await recordAnalysis(analysis);
    return Response.json({ analysis, history });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
