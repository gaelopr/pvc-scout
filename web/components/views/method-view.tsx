import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRightIcon, CheckCircleIcon, ExternalIcon } from "../ui/icons";
import { PageHeader } from "../ui/page-header";
import { Badge, Card, CardHead } from "../ui/primitives";

const STEPS = [
  {
    title: "Preprocess",
    body: "60 Hz notch plus a 0.5–40 Hz zero-phase band-pass, SciPy SOS coefficients so the passband stays stable at 360 Hz.",
    detail: ["Notch 60 Hz · Q 30", "Band-pass 0.5–40 Hz", "Zero-phase (forward–backward)"],
  },
  {
    title: "Detect QRS",
    body: "Pan–Tompkins style: 5–15 Hz band, derivative, squaring, 150 ms integration, adaptive SPKI/NPKI thresholds, search-back, refractory period, refinement to the local extremum.",
    detail: ["5–15 Hz band", "150 ms integration", "Adaptive thresholds"],
  },
  {
    title: "Describe the beat",
    body: "Twenty features per beat: RR timing (prematurity, compensatory pause, local variability, rate) and morphology (QRS width, amplitude, slopes, area, band-energy ratios, skewness, kurtosis, zero crossings, correlation with the patient's own median beat).",
    detail: ["8 timing", "12 morphology", "Per-patient template"],
  },
  {
    title: "Classify",
    body: "Histogram gradient boosting. The decision threshold is tuned once on five held-out records from the training half, then frozen — the test patients never influenced it.",
    detail: ["gbdt · 20 features", "Threshold from validation", "Scored once on DS2"],
  },
];

const LIMITS = [
  "Single lead, one database. MLII only; MIT-BIH is 47 patients recorded 1975–1979, deliberately enriched for hard arrhythmias — a test bed, not a population sample.",
  "A change of beat morphology mid-record breaks the single-record template: record 117 is labelled 0% burden and the ungated model predicts 15%, so the runtime gate withholds that number.",
  "Scores are close to calibrated in aggregate on the held-out records (Brier 0.0041, ECE 0.25 pp, see reports/calibration.json), but an isotonic map fitted on the five validation records made it worse, per-record calibration is not established, and the 0.015 cut is an operating point chosen for sensitivity rather than a probability of a clinical event.",
  "No external validation, no prospective deployment, no demographic subgroup analysis.",
  "0.34% of beats are missed, concentrated in artefact and pacing; misses propagate into the burden estimate.",
  "Burden is conditional on detection (denominator = labelled detected beats), which flatters burden accuracy slightly.",
];

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHead title={title} hint={hint} />
      {children}
    </Card>
  );
}

export function MethodView() {
  return (
    <>
      <PageHeader
        eyebrow="Method & limits"
        title="How the number is produced"
        description="The pipeline, the decisions behind it, and the cases where it should not be trusted. Written to be checked, not admired."
        meta={
          <>
            <Badge tone="accent">
              <CheckCircleIcon size={11} /> Reproducible
            </Badge>
            <Badge>Python 3.12</Badge>
            <Badge>Next.js + FastAPI interface</Badge>
          </>
        }
        actions={
          <Link
            href="/evaluation"
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent hover:underline"
          >
            See the evidence <ArrowRightIcon size={13} />
          </Link>
        }
      />

      <Card>
        <CardHead
          title="Pipeline"
          hint="Four steps, each one measured in the evaluation rather than assumed."
        />
        <ol className="divide-y divide-line">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-4 px-5 py-4">
              <span className="tnum mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-mint bg-accent-soft font-mono text-[11.5px] font-semibold text-accent">
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">{step.title}</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{step.body}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {step.detail.map((item) => (
                    <span
                      key={item}
                      className="rounded-md border border-line bg-raised px-1.5 py-0.5 font-mono text-[10.5px] text-muted"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section title="Who benefits">
          <p className="px-5 py-4 text-[12.5px] leading-relaxed text-ink-2">
            A Holter reading service could triage recordings by predicted burden and review flagged
            minutes instead of whole recordings. A clinic with a single-lead device and no
            cardiologist gets a quantified PVC burden instead of &ldquo;there are some extra beats
            in there&rdquo;.
          </p>
        </Section>
        <Section title="Who could be harmed">
          <p className="px-5 py-4 text-[12.5px] leading-relaxed text-ink-2">
            A false negative hides a high burden in the patient who most needs follow-up; a false
            positive causes anxiety, extra visits and possibly an unnecessary antiarrhythmic. The
            dangerous failure is a rhythm the model misreads (record 117: 0% reference, 15%
            predicted, withheld by the gate). This is a research estimate: it must be
            reviewed by a clinician and must never start, stop or change treatment.
          </p>
        </Section>
      </div>

      <div className="mt-5">
        <Section title="Limitations" hint="Stated up front, not discovered by a reviewer.">
          <ul className="grid gap-x-6 gap-y-2 px-5 py-4 sm:grid-cols-2">
            {LIMITS.map((limit) => (
              <li key={limit} className="flex gap-2.5 text-[12.5px] leading-relaxed text-ink-2">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-pvc/60" />
                {limit}
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section title="How this interface is built" hint="The model is the evaluated one.">
          <div className="space-y-2.5 px-5 py-4 text-[12.5px] leading-relaxed text-ink-2">
            <p>
              Next.js, TypeScript and Tailwind for the interface. Route handlers proxy a FastAPI
              service that imports <span className="font-mono">src/ecgpipe.py</span> and{" "}
              <span className="font-mono">artifacts/model.joblib</span> — nothing about the model is
              re-implemented in JavaScript.
            </p>
            <p>
              Supabase stores a history of runs (source, threshold, counts, burden). It is optional
              and never in the inference path; with no credentials the analyser still works and says
              so.
            </p>
          </div>
        </Section>

        <Section title="Attribution & licence">
          <p className="px-5 py-4 text-[12px] leading-relaxed text-muted">
            MIT-BIH Arrhythmia Database v1.0.0, PhysioNet (Moody &amp; Mark, 2001), ODC-BY 1.0 —
            data and cardiologist reference labels. Pan &amp; Tompkins (1985) QRS detection,
            re-implemented. de Chazal et al. (2004) inter-patient DS1/DS2 split. NumPy, SciPy,
            scikit-learn, wfdb, pandas, FastAPI, Next.js, Tailwind CSS, Supabase. Code MIT; derived
            figures follow the ODC-BY attribution requirement.
          </p>
          <div className="flex flex-wrap gap-3 border-t border-line px-5 py-3">
            <a
              href="https://github.com/gaelopr/pvc-scout"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline"
            >
              Repository <ExternalIcon size={12} />
            </a>
            <a
              href="https://physionet.org/content/mitdb/1.0.0/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink"
            >
              MIT-BIH on PhysioNet <ExternalIcon size={12} />
            </a>
          </div>
        </Section>
      </div>

      <p className="mt-5 px-1 text-[11.5px] leading-relaxed text-muted">
        Rebuild every reported number with{" "}
        <span className="font-mono">python src/run_pipeline.py</span> and{" "}
        <span className="font-mono">python src/train_eval.py</span>; the outputs land in{" "}
        <span className="font-mono">reports/</span>.
      </p>
    </>
  );
}
