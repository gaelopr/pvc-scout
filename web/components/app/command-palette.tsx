"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import {
  BookIcon,
  ChartIcon,
  CopyIcon,
  GridIcon,
  HeartbeatIcon,
  ListIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
  WaveIcon,
} from "../ui/icons";
import { Kbd } from "../ui/primitives";
import { useAnalysis } from "./analysis-provider";

interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: ReactNode;
  keywords?: string;
  run: () => void;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { metrics, analysis, record, copyShareLink, resetThreshold, refreshHistory, runFromQuery } =
    useAnalysis();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands = useMemo<Command[]>(() => {
    const navigate = (href: string) => () => {
      router.push(href);
      onClose();
    };

    const base: Command[] = [
      {
        id: "nav-overview",
        label: "Go to Overview",
        group: "Navigate",
        icon: <GridIcon size={15} />,
        run: navigate("/"),
      },
      {
        id: "nav-analyser",
        label: "Go to Analyser",
        group: "Navigate",
        icon: <SlidersIcon size={15} />,
        run: navigate("/analyse"),
      },
      {
        id: "nav-records",
        label: "Go to Records",
        group: "Navigate",
        icon: <ListIcon size={15} />,
        run: navigate("/records"),
      },
      {
        id: "nav-cohort",
        label: "Go to Cohort",
        group: "Navigate",
        icon: <HeartbeatIcon size={15} />,
        run: navigate("/cohort"),
        keywords: "cohort threshold operating point sensitivity ppv sweep all records",
      },
      {
        id: "nav-evaluation",
        label: "Go to Evaluation",
        group: "Navigate",
        icon: <ChartIcon size={15} />,
        run: navigate("/evaluation"),
      },
      {
        id: "nav-method",
        label: "Go to Method & limits",
        group: "Navigate",
        icon: <BookIcon size={15} />,
        run: navigate("/method"),
      },
    ];

    const records: Command[] = (metrics?.records ?? []).map((id) => ({
      id: `record-${id}`,
      label: `Analyse record ${id}`,
      hint:
        id === "117"
          ? "gate refuses the score"
          : id === "200"
            ? "bigeminy example"
            : undefined,
      group: "Records",
      icon: <WaveIcon size={15} />,
      keywords: `record ${id} ecg mit-bih`,
      run: async () => {
        router.push(`/analyse?record=${id}`);
        await runFromQuery(id);
        onClose();
      },
    }));

    const actions: Command[] = [
      {
        id: "action-run",
        label: `Analyse record ${record}`,
        group: "Actions",
        icon: <SlidersIcon size={15} />,
        run: navigate(`/analyse?record=${record}`),
      },
      {
        id: "action-copy",
        label: "Copy link to this analysis",
        hint: analysis?.record ? `record ${analysis.record}` : "no analysis yet",
        group: "Actions",
        icon: <CopyIcon size={15} />,
        run: () => {
          void copyShareLink();
          onClose();
        },
      },
      {
        id: "action-reset",
        label: "Reset threshold to tuned value",
        group: "Actions",
        icon: <RefreshIcon size={15} />,
        run: () => {
          resetThreshold();
          onClose();
        },
      },
      {
        id: "action-refresh-history",
        label: "Refresh recent analyses",
        group: "Actions",
        icon: <RefreshIcon size={15} />,
        run: () => {
          void refreshHistory();
          onClose();
        },
      },
    ];

    return [...base, ...actions, ...records];
  }, [
    analysis?.record,
    copyShareLink,
    metrics?.records,
    onClose,
    record,
    refreshHistory,
    resetThreshold,
    router,
    runFromQuery,
  ]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands.filter((command) => command.group !== "Records").concat(
      commands.filter((command) => command.group === "Records").slice(0, 4),
    );
    return commands
      .filter((command) =>
        `${command.label} ${command.keywords ?? ""} ${command.group}`.toLowerCase().includes(needle),
      )
      .slice(0, 12);
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((index) => Math.min(index + 1, filtered.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((index) => Math.max(index - 1, 0));
      } else if (event.key === "Enter") {
        event.preventDefault();
        filtered[active]?.run();
      } else if (event.key === "Tab") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, filtered, onClose, open]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  let lastGroup = "";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-ink/25 px-4 pt-[10vh] backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="animate-rise w-full max-w-[560px] overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_40px_80px_-40px_rgba(11,18,32,0.6)]"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <SearchIcon size={16} className="text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search actions, records, pages…"
            aria-label="Search commands"
            className="h-12 w-full bg-transparent text-[14px] text-ink placeholder:text-faint focus:outline-none"
          />
          <Kbd>esc</Kbd>
        </div>

        <div ref={listRef} className="scroll-thin max-h-[340px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-[12.5px] text-muted">
              No matching command. Try a record number such as 117.
            </p>
          ) : (
            filtered.map((command, index) => {
              const showGroup = command.group !== lastGroup;
              lastGroup = command.group;
              return (
                <div key={command.id}>
                  {showGroup ? (
                    <p className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase">
                      {command.group}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    data-index={index}
                    onMouseEnter={() => setActive(index)}
                    onClick={command.run}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                      index === active ? "bg-canvas text-ink" : "text-ink-2 hover:bg-canvas/70"
                    }`}
                  >
                    <span className="text-muted">{command.icon}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                      {command.label}
                    </span>
                    {command.hint ? (
                      <span className="shrink-0 text-[11px] text-faint">{command.hint}</span>
                    ) : null}
                    {index === active ? <Kbd>↵</Kbd> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-raised px-3.5 py-2 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> to move
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>↵</Kbd> to run
          </span>
        </div>
      </div>
    </div>
  );
}
