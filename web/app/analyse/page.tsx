import type { Metadata } from "next";
import { AnalyserView } from "@/components/views/analyser-view";

export const metadata: Metadata = {
  title: "Analyser",
};

export default function Page() {
  return <AnalyserView />;
}
