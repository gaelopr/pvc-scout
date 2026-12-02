"use client";

import { useEffect, useState } from "react";
import { CheckIcon, ChartIcon, RefreshIcon } from "../ui/icons";
import { Card } from "../ui/primitives";
import {
  SCOUT_EVENT,
  SCOUT_MAX,
  SCOUT_TASKS,
  levelFor,
  readScout,
  resetScout,
  type ScoutState,
} from "@/lib/scout-progress";

/**
 * The reading score: a checklist that fills itself as the user does real work in
 * the analyser. Progress is stored in localStorage, so navigating between pages
 * does not reset it.
 */
export function ScoutProgress({ className = "" }: { className?: string }) {
  const [state, setState] = useState<ScoutState>({ done: [], score: 0 });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setState(readScout());
    setReady(true);
    const onScore = (event: Event) => {
      const detail = (event as CustomEvent<ScoutState>).detail;
      setState(detail ? { done: detail.done, score: detail.score } : readScout());
    };
    window.addEventListener(SCOUT_EVENT, onScore);
    return () => window.removeEventListener(SCOUT_EVENT, onScore);
  }, []);

  const level = levelFor(state.score);
  const percent = ready ? Math.round((state.score / SCOUT_MAX) * 100) : 0;
  const complete = state.score >= SCOUT_MAX;

  return (
    <Card className={`min-w-0 overflow-hidden ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
            Scout score
            <span className="rounded-md border border-accent/20 bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-medium text-accent">
              {level.name}
            </span>
          </h2>
          <p className="mt-0.5 text-[12px] text-muted">
            Earned by doing the reading, not by scrolling. {level.next ?? "Every reading step is done."}
          </p>
        </div>
        {state.done.length > 0 ? (
          <button
            type="button"
            onClick={resetScout}
            className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted transition hover:text-ink"
          >
            <RefreshIcon size={12} /> Reset
          </button>
        ) : null}
      </div>

      <div className="grid gap-5 px-5 py-4 lg:grid-cols-[210px_1fr]">
        <div>
          <p className="flex items-baseline gap-1">
            <span className="tnum font-mono text-[34px] leading-none font-semibold text-ink">
              {state.score}
            </span>
            <span className="text-[12px] text-muted">/ {SCOUT_MAX} pts</span>
          </p>
          <div
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-canvas"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={SCOUT_MAX}
            aria-valuenow={state.score}
            aria-label="Scout score"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${
                complete ? "bg-accent" : "bg-accent/80"
              }`}
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted">
            <ChartIcon size={13} />
            {state.done.length} of {SCOUT_TASKS.length} reading steps ·{" "}
            <span className="tnum font-mono">{percent}%</span>
          </p>
        </div>

        <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {SCOUT_TASKS.map((task) => {
            const done = state.done.includes(task.id);
            return (
              <li
                key={task.id}
                className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 transition ${
                  done
                    ? "border-accent/25 bg-accent-soft/50"
                    : "border-line bg-raised"
                }`}
              >
                <span
                  className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    done
                      ? "border-accent bg-accent text-white"
                      : "border-line-strong bg-surface text-transparent"
                  }`}
                >
                  <CheckIcon size={10} />
                </span>
                <span className="min-w-0">
                  <span
                    className={`block text-[12px] leading-snug font-medium ${
                      done ? "text-ink" : "text-ink-2"
                    }`}
                  >
                    {task.label}
                  </span>
                  <span className="block text-[10.5px] leading-snug text-muted">
                    {done ? "done" : `${task.points} pts · ${task.hint}`}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
