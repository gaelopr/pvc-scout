import type { Metadata } from "next";
import { Suspense } from "react";
import { AnalyserView } from "@/components/views/analyser-view";

export const metadata: Metadata = {
  title: "Analyser",
};

interface AnalyserSearch {
  record?: string;
  threshold?: string;
  mode?: string;
}

/**
 * The query string is part of the analyser's identity: `/analyse?record=210` and
 * `/analyse?record=202&threshold=0.05` are different views. Keying the client
 * view on it remounts the boot effect when a link changes the query while the
 * route is already open — otherwise the URL would update and the page would not.
 *
 * Reading `searchParams` is request-time work, so it sits behind Suspense (this
 * project builds with `cacheComponents`).
 */
export default function Page({ searchParams }: { searchParams: Promise<AnalyserSearch> }) {
  return (
    <Suspense fallback={<div className="h-[280px] animate-pulse rounded-xl border border-line bg-surface" />}>
      <AnalyserRoute searchParams={searchParams} />
    </Suspense>
  );
}

async function AnalyserRoute({ searchParams }: { searchParams: Promise<AnalyserSearch> }) {
  const params = await searchParams;
  const key = `${params.record ?? ""}|${params.threshold ?? ""}|${params.mode ?? ""}`;
  return <AnalyserView key={key} />;
}
