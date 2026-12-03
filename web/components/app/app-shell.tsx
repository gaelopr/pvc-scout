"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  AlertIcon,
  BookIcon,
  ChartIcon,
  CloseIcon,
  ExternalIcon,
  GridIcon,
  HeartbeatIcon,
  ListIcon,
  MenuIcon,
  SearchIcon,
  SlidersIcon,
} from "../ui/icons";
import { Kbd, StatusDot } from "../ui/primitives";
import { AnalysisProvider, useAnalysis } from "./analysis-provider";
import { CommandPalette } from "./command-palette";

const NAV = [
  {
    group: "Workspace",
    items: [
      { href: "/", label: "Overview", icon: <GridIcon size={16} /> },
      { href: "/analyse", label: "Analyser", icon: <SlidersIcon size={16} /> },
      { href: "/records", label: "Records", icon: <ListIcon size={16} /> },
      { href: "/cohort", label: "Cohort", icon: <HeartbeatIcon size={16} /> },
    ],
  },
  {
    group: "Reference",
    items: [
      { href: "/evaluation", label: "Evaluation", icon: <ChartIcon size={16} /> },
      { href: "/method", label: "Method & limits", icon: <BookIcon size={16} /> },
    ],
  },
];

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { recordIndex, reviewed } = useAnalysis();
  const unread = recordIndex
    ? recordIndex.rows.filter((row) => !reviewed.includes(row.record)).length
    : 0;
  return (
    <nav aria-label="Main" className="space-y-5">
      {NAV.map((section) => (
        <div key={section.group}>
          <p className="px-2 pb-1.5 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase">
            {section.group}
          </p>
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                      active
                        ? "bg-accent-soft text-accent"
                        : "text-ink-2 hover:bg-canvas hover:text-ink"
                    }`}
                  >
                    <span className={active ? "text-accent" : "text-faint group-hover:text-muted"}>
                      {item.icon}
                    </span>
                    {item.label}
                    {item.href === "/records" && unread > 0 ? (
                      <span
                        aria-label={`${unread} readings to review`}
                        className="ml-auto rounded-full border border-accent/20 bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent"
                      >
                        {unread}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SidebarFooter() {
  const { tunedThreshold } = useAnalysis();
  return (
    <div className="space-y-3 border-t border-line p-3">
      <div className="rounded-xl border border-line bg-raised px-3 py-2.5">
        <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-2">
          <StatusDot /> Research prototype
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-muted">
          Not a medical device. Threshold {tunedThreshold.toFixed(4)} · gbdt on 20 features.
        </p>
      </div>
      <a
        href="https://github.com/gaelopr/pvc-scout"
        target="_blank"
        rel="noreferrer"
        className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-muted transition hover:bg-canvas hover:text-ink"
      >
        Source repository
        <ExternalIcon size={13} />
      </a>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { bootError } = useAnalysis();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLElement &&
        (event.target.tagName === "INPUT" ||
          event.target.tagName === "TEXTAREA" ||
          event.target.tagName === "SELECT" ||
          event.target.isContentEditable);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (event.key === "/" && !typing) {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = drawerOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[90] focus:rounded-lg focus:border focus:border-line focus:bg-surface focus:px-3 focus:py-2 focus:text-[12.5px] focus:font-medium focus:shadow"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-line bg-surface lg:flex">
        <Link href="/" className="flex h-16 items-center gap-2.5 px-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.png" alt="" width={30} height={30} className="rounded-md" />
          <span className="min-w-0">
            <span className="block text-[14.5px] leading-none font-semibold text-ink">
              PVC Scout
            </span>
            <span className="mt-1 block text-[10.5px] tracking-[0.06em] text-faint uppercase">
              ECG burden analysis
            </span>
          </span>
        </Link>

        <div className="px-3 pb-4">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full items-center justify-between rounded-[10px] border border-line-strong bg-raised px-2.5 py-2 text-[12.5px] text-muted transition hover:border-faint hover:bg-surface"
          >
            <span className="flex items-center gap-2">
              <SearchIcon size={14} />
              Quick search
            </span>
            <span className="flex items-center gap-1">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
        </div>

        <div className="scroll-thin flex-1 overflow-y-auto px-3 pb-4">
          <NavList />
        </div>
        <SidebarFooter />
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between border-b border-line bg-surface/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
        <Link href="/" className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.png" alt="" width={26} height={26} className="rounded-md" />
          <span className="text-[14px] font-semibold text-ink">PVC Scout</span>
        </Link>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open quick search"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-canvas hover:text-ink"
          >
            <SearchIcon size={16} />
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-canvas hover:text-ink"
          >
            <MenuIcon size={18} />
          </button>
        </div>
      </header>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-ink/30 backdrop-blur-[1px]"
          />
          <div className="animate-rise absolute inset-y-0 left-0 flex w-[280px] flex-col border-r border-line bg-surface shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo-mark.png" alt="" width={24} height={24} className="rounded-md" />
                <span className="text-[14px] font-semibold">PVC Scout</span>
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-canvas"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">
              <NavList onNavigate={() => setDrawerOpen(false)} />
            </div>
            <SidebarFooter />
          </div>
        </div>
      ) : null}

      <div className="overflow-x-clip lg:pl-[248px]">
        <main id="main" className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-8 sm:py-8">
          {bootError ? (
            <div
              role="alert"
              className="mb-5 flex flex-col gap-3 rounded-xl border border-pvc/30 bg-pvc-soft/60 px-4 py-3 sm:flex-row sm:items-start"
            >
              <AlertIcon size={16} className="mt-0.5 shrink-0 text-pvc" />
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-semibold text-ink">
                  The evaluation data could not be loaded
                </p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{bootError}</p>
              </div>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="self-start rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-[12px] font-medium text-ink-2 transition hover:text-ink"
              >
                Retry
              </button>
            </div>
          ) : null}
          {children}
        </main>
        <footer className="mx-auto w-full max-w-[1180px] px-4 pb-8 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-[11.5px] text-muted">
            <p>
              Research prototype — outputs are estimates and must be reviewed by a clinician.
            </p>
            <p className="font-mono text-faint">MIT-BIH (ODC-BY 1.0) · code MIT</p>
          </div>
        </footer>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AnalysisProvider>
      <Shell>{children}</Shell>
    </AnalysisProvider>
  );
}
