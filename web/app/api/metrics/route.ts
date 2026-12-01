import { pyGet } from "@/lib/pyapi";
import type { Metrics } from "@/lib/types";

export async function GET() {
  try {
    return Response.json(await pyGet<Metrics>("/metrics"));
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
