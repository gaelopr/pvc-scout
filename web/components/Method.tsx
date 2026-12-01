import { Card, CardHead } from "./ui";

const STEPS = [
  {
    title: "Preprocess",
    body: "60 Hz notch plus a 0.5–40 Hz zero-phase band-pass (SciPy SOS filtering).",
  },
  {
    title: "Detect QRS",
    body: "Pan–Tompkins style: 5–15 Hz band, derivative, squaring, 150 ms integration, adaptive SPKI/NPKI thresholds, search-back, refractory period, refinement to the local extremum.",
  },
  {
    title: "Describe each beat",
    body: "20 features: RR timing (prematurity ratio, compensatory-pause ratio, local RR variability, rate) and morphology (QRS width from a smoothed derivative envelope, amplitude, slopes, area, band energy ratios, skewness, kurtosis, zero crossings, correlation with the patient's own median beat).",
  },
  {
    title: "Classify",
    body: "Histogram gradient boosting, threshold tuned once on five held-out records drawn from the training half of the inter-patient split.",
  },
];

const LIMITS = [
  "Single lead, one database. MLII only; MIT-BIH is 47 patients recorded 1975–1979, deliberately enriched for hard arrhythmias — a test bed, not a population sample.",
  "Paced rhythms and fusion beats break it: record 117 is scored at 0% burden and predicted at 15%.",
  "Scores are not calibrated probabilities. The threshold sits at 0.015 because the classifier is trained with balanced class weights; only the ranking is meaningful.",
  "No external validation, no prospective deployment, no demographic subgroup analysis.",
  "0.34% of beats are missed, concentrated in artefact and pacing, and misses propagate into the burden estimate.",
  "Burden is conditional on detection (denominator = labelled detected beats), which flatters burden accuracy slightly.",
];

export default function Method() {
  return (
    <div className="space-y-4">
      <Card>
        <CardHead
          title="Pipeline"
          hint="Every number on the Analyse tab is produced live by this pipeline, not staged."
        />
        <ol className="divide-y divide-line">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-4 px-5 py-3.5">
              <span className="tnum mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-mint-soft font-mono text-[11.5px] font-semibold text-teal">
                {index + 1}
              </span>
              <div>
                <p className="text-[13px] font-semibold text-ink">{step.title}</p>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHead title="Who benefits" />
          <p className="px-5 py-4 text-[12.5px] leading-relaxed text-ink-2">
            A Holter reading service could triage recordings by predicted burden and review flagged
            minutes instead of whole recordings. A clinic with a single-lead device and no
            cardiologist gets a quantified PVC burden instead of &ldquo;there are some extra beats
            in there&rdquo;.
          </p>
        </Card>
        <Card>
          <CardHead title="Who could be harmed" />
          <p className="px-5 py-4 text-[12.5px] leading-relaxed text-ink-2">
            A false negative hides a high burden in the patient who most needs follow-up; a false
            positive causes anxiety, extra visits and possibly an unnecessary antiarrhythmic. The
            dangerous failure is the paced-rhythm case. Output is a research estimate, must be
            reviewed by a clinician, and must never be used to start, stop or change treatment. Not
            a diagnostic device; no regulatory clearance.
          </p>
        </Card>
      </div>

      <Card>
        <CardHead title="Limitations" hint="Stated, not discovered by a reviewer." />
        <ul className="space-y-2 px-5 py-4">
          {LIMITS.map((limit) => (
            <li key={limit} className="flex gap-2.5 text-[12.5px] leading-relaxed text-ink-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-pvc/70" />
              {limit}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHead title="How this interface is built" hint="The model is the same one the evaluation measured." />
        <div className="space-y-2.5 px-5 py-4 text-[12.5px] leading-relaxed text-ink-2">
          <p>
            <span className="font-semibold text-ink">Next.js + TypeScript + Tailwind</span> for the
            interface; route handlers proxy to a{" "}
            <span className="font-semibold text-ink">FastAPI</span> service that imports{" "}
            <span className="font-mono">src/ecgpipe.py</span> and{" "}
            <span className="font-mono">artifacts/model.joblib</span> — the exact code and weights
            behind <span className="font-mono">reports/</span>. Nothing is re-implemented in
            JavaScript.
          </p>
          <p>
            <span className="font-semibold text-ink">Supabase</span> stores each run (source,
            threshold, bead and burden counts) so past analyses survive a reload. It holds no
            signal data and is not in the inference path: if it is not configured, analysis still
            works and the recent-runs list explains what to set.
          </p>
        </div>
      </Card>

      <Card>
        <CardHead title="Attribution & licence" />
        <p className="px-5 py-4 text-[12px] leading-relaxed text-muted">
          MIT-BIH Arrhythmia Database v1.0.0, PhysioNet (Moody &amp; Mark, 2001), ODC-BY 1.0 — data
          and the cardiologist reference labels. Pan &amp; Tompkins (1985) QRS detection algorithm,
          re-implemented here. de Chazal et al. (2004) inter-patient DS1/DS2 split. NumPy, SciPy,
          scikit-learn, wfdb, pandas, FastAPI, Next.js, Tailwind CSS, Supabase. Code drafted with
          an AI coding assistant and reviewed by the author; every reported number is produced by
          the scripts in this repository. Code MIT; derived figures follow the ODC-BY attribution
          requirement.
        </p>
      </Card>
    </div>
  );
}
