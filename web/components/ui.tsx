import type { ReactNode } from "react";

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <section
      className={`rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}
    >
      {children}
    </section>
  );
}

export function CardHead({
  title,
  hint,
  right,
}: {
  title: string;
  hint?: string;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
      <div>
        <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        {hint ? <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{hint}</p> : null}
      </div>
      {right}
    </div>
  );
}

export function Metric({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "default" | "accent" | "warn";
}) {
  const valueTone =
    tone === "accent" ? "text-teal" : tone === "warn" ? "text-pvc" : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="text-[11.5px] font-medium tracking-wide text-muted uppercase">{label}</div>
      <div className={`tnum mt-1.5 text-[26px] leading-none font-semibold ${valueTone}`}>
        {value}
      </div>
      {sub ? <div className="mt-1.5 text-[12px] text-muted">{sub}</div> : null}
    </div>
  );
}

export function Pill({
  children,
  tone = "mint",
}: {
  children: ReactNode;
  tone?: "mint" | "warn" | "plain";
}) {
  const styles =
    tone === "warn"
      ? "border-amber/30 bg-amber/10 text-[#8a5300]"
      : tone === "plain"
        ? "border-line bg-canvas text-ink-2"
        : "border-mint bg-mint-soft text-teal";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-[3px] text-[11.5px] font-medium ${styles}`}
    >
      {children}
    </span>
  );
}

export function pct(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined || Number.isNaN(value)
    ? "n/a"
    : `${value.toFixed(digits)}%`;
}

export function num(value: number | null | undefined, digits = 3): string {
  return value === null || value === undefined || Number.isNaN(value)
    ? "n/a"
    : value.toFixed(digits);
}
