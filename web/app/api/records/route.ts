import { pyGet } from "@/lib/pyapi";
import type { RecordIndex } from "@/lib/types";

export async function GET() {
  try {
    return Response.json(await pyGet<RecordIndex>("/records"));
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
