"use client";

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { CheckIcon, ChevronDownIcon, InfoIcon } from "./icons";

/* -------------------------------------------------------------------------- */
/* Buttons                                                                    */
/* -------------------------------------------------------------------------- */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent text-white border border-transparent shadow-[0_1px_2px_rgba(11,18,32,0.16)] hover:bg-accent-strong active:translate-y-px",
  secondary:
    "bg-surface text-ink border border-line-strong hover:bg-raised hover:border-faint active:translate-y-px",
  ghost: "bg-transparent text-ink-2 border border-transparent hover:bg-canvas hover:text-ink",
  danger: "bg-pvc text-white border border-transparent hover:brightness-95 active:translate-y-px",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-3 text-[12.5px] gap-1.5 rounded-lg",
  md: "h-9.5 px-3.5 text-[13px] gap-2 rounded-[10px]",
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  icon,
  iconRight,
  className = "",
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={`inline-flex select-none items-center justify-center font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-55 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    >
      {loading ? <Spinner /> : icon}
      {children}
      {iconRight}
    </button>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-t-transparent opacity-70 ${className}`}
    />
  );
}

export function IconButton({
  label,
  children,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-canvas hover:text-ink ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Surfaces                                                                   */
/* -------------------------------------------------------------------------- */

export function Card({
  id,
  className = "",
  children,
  interactive = false,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
  interactive?: boolean;
}) {
  return (
    <section
      id={id}
      className={`card-lift rounded-[14px] border border-line bg-surface shadow-[0_1px_2px_rgba(11,18,32,0.04)] ${
        interactive ? "card-lift-hover" : ""
      } ${className}`}
    >
      {children}
    </section>
  );
}

export function CardHead({
  title,
  hint,
  right,
  className = "",
}: {
  title: ReactNode;
  hint?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5 ${className}`}
    >
      <div className="min-w-0">
        <h2 className="text-[13.5px] font-semibold text-ink">{title}</h2>
        {hint ? <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{hint}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Badges & labels                                                            */
/* -------------------------------------------------------------------------- */

type Tone = "neutral" | "accent" | "warn" | "danger" | "violet";

const TONES: Record<Tone, string> = {
  neutral: "border-line bg-canvas text-ink-2",
  accent: "border-mint bg-accent-soft text-accent",
  warn: "border-amber/25 bg-amber-soft text-amber",
  danger: "border-pvc/25 bg-pvc-soft text-pvc",
  violet: "border-violet/20 bg-violet/5 text-violet",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-surface px-1 font-sans text-[10.5px] font-medium text-muted shadow-[0_1px_0_rgba(11,18,32,0.04)]">
      {children}
    </kbd>
  );
}

/* -------------------------------------------------------------------------- */
/* Form controls                                                              */
/* -------------------------------------------------------------------------- */

export function Field({
  label,
  hint,
  htmlFor,
  children,
  className = "",
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={htmlFor} className="block text-[12px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11.5px] leading-relaxed text-muted">{hint}</p> : null}
    </div>
  );
}

const CONTROL =
  "w-full rounded-[9px] border border-line-strong bg-surface px-2.5 text-[13px] text-ink transition placeholder:text-faint hover:border-faint focus:border-accent focus:ring-2 focus:ring-accent/15 focus:outline-none";

export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${CONTROL} h-9 ${className}`} {...props} />;
}

export function Select({
  className = "",
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={`${CONTROL} h-9 appearance-none pr-8 ${className}`} {...props}>
        {children}
      </select>
      <ChevronDownIcon
        size={14}
        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"
      />
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: { value: T; label: string; icon?: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="grid grid-flow-col auto-cols-fr gap-1 rounded-[10px] border border-line bg-canvas p-1"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] font-medium transition ${
              active
                ? "bg-surface text-ink shadow-[0_1px_2px_rgba(11,18,32,0.08)]"
                : "text-muted hover:text-ink-2"
            }`}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  id?: string;
}) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <label htmlFor={inputId} className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-ink-2">
      <input
        id={inputId}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-3.5 w-3.5 cursor-pointer rounded border-line-strong accent-accent"
      />
      {label}
    </label>
  );
}

/* -------------------------------------------------------------------------- */
/* Feedback                                                                   */
/* -------------------------------------------------------------------------- */

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-canvas ${className}`} aria-hidden="true" />;
}

export function EmptyState({
  icon,
  title,
  body,
  action,
  className = "",
}: {
  icon?: ReactNode;
  title: string;
  body: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center px-6 py-12 text-center ${className}`}>
      {icon ? (
        <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-canvas text-muted">
          {icon}
        </span>
      ) : null}
      <p className="text-[13.5px] font-semibold text-ink">{title}</p>
      <div className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">{body}</div>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Tooltip({
  content,
  children,
  side = "top",
  className = "",
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom";
  className?: string;
}) {
  return (
    <span className={`group/tip relative inline-flex ${className}`}>
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute left-1/2 z-50 w-max max-w-[240px] -translate-x-1/2 rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] leading-snug font-normal text-white opacity-0 shadow-lg transition-opacity duration-150 group-focus-within/tip:opacity-100 group-hover/tip:opacity-100 ${
          side === "top" ? "bottom-full mb-2" : "top-full mt-2"
        }`}
      >
        {content}
      </span>
    </span>
  );
}

export function Hint({ label }: { label: string }) {
  return (
    <Tooltip content={label}>
      <span
        tabIndex={0}
        className="inline-flex cursor-help items-center text-faint transition hover:text-muted"
        aria-label={label}
      >
        <InfoIcon size={13} />
      </span>
    </Tooltip>
  );
}

export function StatusDot({ tone = "accent" }: { tone?: "accent" | "warn" | "danger" }) {
  const color =
    tone === "accent" ? "bg-accent" : tone === "warn" ? "bg-amber" : "bg-pvc";
  return (
    <span className="relative inline-flex h-2 w-2">
      <span className={`absolute inline-flex h-full w-full rounded-full ${color} opacity-30`} />
      <span className={`relative inline-flex h-2 w-2 rounded-full ${color}`} />
    </span>
  );
}

export function SavedNote({ saved }: { saved: boolean }) {
  if (!saved) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-accent">
      <CheckIcon size={12} /> saved
    </span>
  );
}
