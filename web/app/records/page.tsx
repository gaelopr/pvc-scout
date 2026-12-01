import type { Metadata } from "next";
import { RecordsView } from "@/components/views/records-view";

export const metadata: Metadata = {
  title: "Records",
};

export default function Page() {
  return <RecordsView />;
}
