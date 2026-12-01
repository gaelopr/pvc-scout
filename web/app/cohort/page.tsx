import type { Metadata } from "next";
import { CohortView } from "@/components/views/cohort-view";

export const metadata: Metadata = {
  title: "Cohort",
};

export default function Page() {
  return <CohortView />;
}
