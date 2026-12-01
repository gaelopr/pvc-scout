import { listAnalyses } from "@/lib/history";

export async function GET(request: Request) {
  const limit = Number(new URL(request.url).searchParams.get("limit") ?? 8);
  const state = await listAnalyses(Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 50) : 8);
  return Response.json(state);
}
