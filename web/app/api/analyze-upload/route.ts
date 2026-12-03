import { recordAnalysis } from "@/lib/history";
import { pyUpload } from "@/lib/pyapi";
import type { Analysis } from "@/lib/types";

const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(request: Request) {
  const incoming = await request.formData().catch(() => null);
  const file = incoming?.get("file");

  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "Attach a CSV or TXT file first." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "That file is larger than 20 MB." }, { status: 413 });
  }

  const fs = Number(incoming?.get("fs") ?? 360);
  const units = String(incoming?.get("units") ?? "mV");
  const rawThreshold = Number(incoming?.get("threshold"));
  const threshold =
    Number.isFinite(rawThreshold) && rawThreshold > 0 && rawThreshold < 1 ? rawThreshold : null;

  // The client keeps one id across its retries, so a cold start cannot leave two
  // analyses of the same file behind. Unknown or malformed ids are dropped.
  const rawRequestId = incoming?.get("requestId");
  const requestId =
    typeof rawRequestId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(rawRequestId)
      ? rawRequestId
      : null;

  const form = new FormData();
  form.append("file", file, file.name || "ecg.csv");
  form.append("fs", String(Number.isFinite(fs) ? fs : 360));
  form.append("units", units === "uV" ? "uV" : "mV");
  if (threshold !== null) form.append("threshold", String(threshold));
  if (requestId) form.append("request_id", requestId);

  try {
    const analysis = await pyUpload<Analysis>("/analyze-upload", form);
    const history = await recordAnalysis(analysis);
    return Response.json({ analysis, history });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
