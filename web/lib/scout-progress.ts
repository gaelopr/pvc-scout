/**
 * The reading score. Tasks are awarded from real interactions (running a record,
 * stepping the strip, tuning the threshold, opening the documented failure) and
 * stored in localStorage so the score survives navigation. Everything is guarded
 * for SSR and private-mode storage.
 */
export const SCOUT_TASKS = [
  { id: "first-run", label: "Run a held-out record", points: 20, hint: "Any of the 22 test patients." },
  { id: "upload", label: "Analyse your own ECG", points: 25, hint: "Bring a CSV or TXT single lead." },
  { id: "failure-case", label: "Open the refused record", points: 20, hint: "Record 117, the documented miss the gate withholds." },
  { id: "inspect-strip", label: "Inspect the signal", points: 15, hint: "Step the strip or jump to a minute." },
  { id: "tune-threshold", label: "Tune the threshold", points: 10, hint: "Move the decision boundary and re-run." },
  { id: "export-report", label: "Export a report", points: 10, hint: "Download the Markdown reading." },
] as const;

export type ScoutTaskId = (typeof SCOUT_TASKS)[number]["id"];

export const SCOUT_MAX = SCOUT_TASKS.reduce((total, task) => total + task.points, 0);

const STORAGE_KEY = "pvc-scout:score";
const EVENT = "pvc-scout:score";

export interface ScoutState {
  done: ScoutTaskId[];
  score: number;
}

export function levelFor(score: number): { name: string; next: string | null } {
  if (score >= SCOUT_MAX) return { name: "Scout", next: null };
  if (score >= 65) return { name: "Analyst", next: "Reach 100 for Scout" };
  if (score >= 30) return { name: "Reader", next: `${SCOUT_MAX - score} pts to Analyst` };
  return { name: "Observer", next: `${30 - score} pts to Reader` };
}

function parse(raw: string | null): ScoutState {
  if (!raw) return { done: [], score: 0 };
  try {
    const parsed = JSON.parse(raw) as { done?: unknown };
    const rawDone: unknown[] = Array.isArray(parsed.done) ? parsed.done : [];
    const done = SCOUT_TASKS.filter((task) => rawDone.includes(task.id)).map((task) => task.id);
    return { done, score: scoreOf(done) };
  } catch {
    return { done: [], score: 0 };
  }
}

function scoreOf(done: ScoutTaskId[]): number {
  return SCOUT_TASKS.filter((task) => done.includes(task.id)).reduce(
    (total, task) => total + task.points,
    0,
  );
}

export function readScout(): ScoutState {
  if (typeof window === "undefined") return { done: [], score: 0 };
  try {
    return parse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return { done: [], score: 0 };
  }
}

/** Award a task once. Safe to call from any interaction handler. */
export function awardTask(id: ScoutTaskId): void {
  if (typeof window === "undefined") return;
  const current = readScout();
  if (current.done.includes(id)) return;
  const done = [...current.done, id];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ done }));
  } catch {
    // private mode: the score simply does not persist
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { done, score: scoreOf(done) } }));
}

export function resetScout(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { done: [], score: 0 } }));
}

export const SCOUT_EVENT = EVENT;
