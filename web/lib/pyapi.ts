/**
 * Server-side client for the Python inference service (api/main.py).
 * Route handlers proxy through this so the browser only ever talks to Next.js.
 */
import { headers as incomingHeaders } from "next/headers";

const BASE = process.env.PY_API_URL ?? "http://127.0.0.1:8000";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function describeError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) {
      const messages = body.detail
        .map((item) => (item as { msg?: string }).msg)
        .filter((msg): msg is string => Boolean(msg));
      if (messages.length) return messages.join("; ");
    }
  } catch {
    // fall through to the generic message
  }
  return `The inference service answered ${response.status}.`;
}

const NOT_RUNNING =
  process.env.NODE_ENV === "production"
    ? "The inference service did not answer in time. The free hosting instance wakes " +
      "about a minute after being idle; the page retries by itself, so this usually " +
      "resolves without a reload."
    : "The inference service is not reachable. Start it from the repository root with " +
      "`python -m uvicorn api.main:app --host 127.0.0.1 --port 8000`.";

async function request<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  // The API is only reachable on loopback, so this header is trustworthy: without
  // it every visitor would share the server's address in the per-client rate
  // limiter. Present only when the API opts in (PVC_TRUST_PROXY=1).
  const forwarded = (await incomingHeaders()).get("x-forwarded-for");
  const requestHeaders = new Headers(init.headers);
  if (forwarded) requestHeaders.set("x-forwarded-for", forwarded);

  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: requestHeaders,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    throw new ApiError(timedOut ? "The inference service timed out." : NOT_RUNNING, 503);
  }
  if (!response.ok) {
    throw new ApiError(await describeError(response), response.status);
  }
  return (await response.json()) as T;
}

export function pyGet<T>(path: string, timeoutMs = 20_000): Promise<T> {
  return request<T>(path, { method: "GET" }, timeoutMs);
}

export function pyPost<T>(path: string, body: unknown, timeoutMs = 120_000): Promise<T> {
  return request<T>(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
}

export function pyUpload<T>(path: string, form: FormData, timeoutMs = 180_000): Promise<T> {
  return request<T>(path, { method: "POST", body: form }, timeoutMs);
}
