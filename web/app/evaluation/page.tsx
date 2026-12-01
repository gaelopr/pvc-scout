import type { Metadata } from "next";
import { EvaluationView } from "@/components/views/evaluation-view";

export const metadata: Metadata = {
  title: "Evaluation",
};

export default function Page() {
  return <EvaluationView />;
}
