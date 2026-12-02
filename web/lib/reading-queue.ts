/**
 * Which held-out readings are closed. A record enters the queue by existing in
 * the index and leaves it when the reader exports the report or closes the
 * reading in the analyser. Stored in localStorage so the queue survives
 * navigation; guarded for SSR and private-mode storage.
 */
const STORAGE_KEY = "pvc-scout:reviewed";
const EVENT = "pvc-scout:queue";

function parse(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function readReviewed(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return parse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

/** Close a reading. Idempotent: marking the same record twice is a no-op. */
export function markRecordReviewed(record: string): void {
  if (typeof window === "undefined") return;
  const current = readReviewed();
  if (current.includes(record)) return;
  const next = [...current, record];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // private mode: the queue simply does not persist
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { reviewed: next } }));
}

export function resetReviewed(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { reviewed: [] } }));
}

export const QUEUE_EVENT = EVENT;
