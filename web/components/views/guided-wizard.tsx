"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAnalysis } from "../app/analysis-provider";
import { ArrowRightIcon, CheckIcon, ChevronLeftIcon, UploadIcon, WaveIcon } from "../ui/icons";
import { Badge, Button, Card, Skeleton } from "../ui/primitives";
import { pct } from "@/lib/format";

interface Option {
  record: string;
  title: string;
  body: string;
  tone: "accent" | "warn" | "neutral";
}

const STEPS = ["Pick a patient", "See what to expect", "Read the result"];

/**
 * A three-step guided reading. Each step only asks one question, and the last
 * one runs the pipeline and hands the user to the analyser with the result open.
 */
export function GuidedWizard() {
  const router = useRouter();
  const { recordIndex, loadingIndex, threshold, runRecord, running } = useAnalysis();
  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);

  const rows = recordIndex?.rows ?? [];
  const withPvc = [...rows].sort((a, b) => b.pvcRef - a.pvcRef);
  const highest = withPvc.find((row) => row.record !== "200" && row.record !== "117");
  const clean = rows
    .filter((row) => row.burdenRefPct === 0)
    .sort((a, b) => Math.abs(a.burdenErrPp) - Math.abs(b.burdenErrPp))[0];

  const catalogue: Option[] = [];
  if (rows.some((row) => row.record === "200")) {
    catalogue.push({
      record: "200",
      title: "Ventricular bigeminy",
      body: "Every second beat is a PVC. The clearest positive case in the test set.",
      tone: "accent",
    });
  }
  if (rows.some((row) => row.record === "117")) {
    catalogue.push({
      record: "117",
      title: "Gate refuses the score",
      body: "0% reference; the ungated model reads 15% from a stretch with a different beat shape. The gate withholds it.",
      tone: "warn",
    });
  }
  if (highest) {
    catalogue.push({
      record: highest.record,
      title: "Highest PVC count",
      body: `${highest.pvcRef} PVCs in ${highest.nBeats.toLocaleString()} beats (${highest.burdenRefPct.toFixed(1)}% reference).`,
      tone: "accent",
    });
  }
  if (clean) {
    catalogue.push({
      record: clean.record,
      title: "No PVCs in the reference",
      body: "A zero-burden record: the model should stay near zero, and rarely is exactly zero.",
      tone: "neutral",
    });
  }

  const picked = rows.find((row) => row.record === choice) ?? null;

  const start = async () => {
    if (!choice) return;
    const result = await runRecord(choice, threshold);
    if (result) router.push(`/analyse?record=${choice}`);
  };

  return (
    <Card className="min-w-0 lg:col-span-7">
      <div className="border-b border-line px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-ink">Guided reading</h2>
          <span className="text-[11px] text-muted">
            step {step + 1} of {STEPS.length}
          </span>
        </div>
        <ol className="mt-2.5 flex items-center gap-1.5">
          {STEPS.map((label, index) => {
            const done = index < step;
            const active = index === step;
            return (
              <li key={label} className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10.5px] font-semibold ${
                    done
                      ? "border-accent bg-accent text-white"
                      : active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line-strong bg-surface text-faint"
                  }`}
                >
                  {done ? <CheckIcon size={10} /> : index + 1}
                </span>
                <span
                  className={`hidden truncate text-[11px] sm:block ${
                    active ? "font-medium text-ink" : "text-muted"
                  }`}
                >
                  {label}
                </span>
                {index < STEPS.length - 1 ? (
                  <span className={`h-px flex-1 ${done ? "bg-accent/40" : "bg-line"}`} />
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="p-5">
        {step === 0 ? (
          loadingIndex ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} className="h-[74px] rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {catalogue.map((option) => {
                const selected = choice === option.record;
                return (
                  <button
                    key={option.record}
                    type="button"
                    onClick={() => setChoice(option.record)}
                    aria-pressed={selected}
                    className={`group rounded-xl border px-3 py-2.5 text-left transition ${
                      selected
                        ? "border-accent bg-accent-soft/60 ring-2 ring-accent/20"
                        : "border-line bg-raised hover:border-line-strong hover:bg-surface"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">{option.title}</span>
                      <Badge tone={option.tone}>record {option.record}</Badge>
                    </span>
                    <span className="mt-1 block text-[11.5px] leading-snug text-muted">
                      {option.body}
                    </span>
                  </button>
                );
              })}
            </div>
          )
        ) : null}

        {step === 1 && picked ? (
          <div className="animate-rise space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-raised px-3 py-2.5">
                <p className="text-[10.5px] font-medium tracking-[0.06em] text-muted uppercase">
                  Reference burden
                </p>
                <p className="tnum mt-1 font-mono text-[19px] leading-none font-semibold text-ink">
                  {pct(picked.burdenRefPct)}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-raised px-3 py-2.5">
                <p className="text-[10.5px] font-medium tracking-[0.06em] text-muted uppercase">
                  PVCs / beats
                </p>
                <p className="tnum mt-1 font-mono text-[19px] leading-none font-semibold text-ink">
                  {picked.pvcRef}
                  <span className="text-[12px] font-normal text-muted">
                    {" "}
                    / {picked.nBeats.toLocaleString()}
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-line bg-raised px-3 py-2.5">
                <p className="text-[10.5px] font-medium tracking-[0.06em] text-muted uppercase">
                  Threshold
                </p>
                <p className="tnum mt-1 font-mono text-[19px] leading-none font-semibold text-ink">
                  {threshold.toFixed(4)}
                </p>
              </div>
            </div>
            <p className="text-[11.5px] leading-relaxed text-muted">
              {picked.record === "117"
                ? "This record changes beat morphology around minute 12. The ungated model reads ~15% from the first stretch; the reliability gate refuses to report a burden, and the evidence is still shown."
                : "The run uses detected peaks, so live numbers can differ slightly from the stored table. The 22 records were never used for training."}
            </p>
          </div>
        ) : null}

        {step === 1 && !picked ? (
          <p className="text-[12.5px] text-muted">Pick a record first.</p>
        ) : null}

        {step === 2 && picked ? (
          <div className="animate-rise space-y-3">
            <p className="text-[12.5px] leading-relaxed text-ink-2">
              Ready to run <span className="font-semibold text-ink">record {picked.record}</span> at
              threshold <span className="font-mono">{threshold.toFixed(4)}</span>. The analyser
              opens with the verdict, the burden chart and the flagged beats.
            </p>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2.5">
              <WaveIcon size={15} className="text-accent" />
              <span className="text-[11.5px] text-muted">
                CPU only · about 4 s · results are estimates, not a diagnosis
              </span>
            </div>
          </div>
        ) : null}

        {step === 2 && !picked ? (
          <p className="text-[12.5px] text-muted">Pick a record first.</p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          {step > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setStep((current) => Math.max(0, current - 1))}
              icon={<ChevronLeftIcon size={14} />}
            >
              Back
            </Button>
          ) : (
            <Link href="/analyse?mode=upload">
              <Button size="sm" variant="ghost" icon={<UploadIcon size={14} />}>
                Use my own ECG
              </Button>
            </Link>
          )}

          <span className="ml-auto flex items-center gap-2">
            {step < 2 ? (
              <Button
                size="sm"
                variant="primary"
                disabled={!choice}
                onClick={() => setStep((current) => Math.min(2, current + 1))}
                iconRight={<ArrowRightIcon size={14} />}
              >
                Continue
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                loading={running}
                disabled={!choice}
                onClick={() => void start()}
                icon={<WaveIcon size={15} />}
              >
                Analyse record {choice ?? ""}
              </Button>
            )}
          </span>
        </div>
      </div>
    </Card>
  );
}
