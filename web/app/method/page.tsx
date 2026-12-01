import type { Metadata } from "next";
import { MethodView } from "@/components/views/method-view";

export const metadata: Metadata = {
  title: "Method & limits",
};

export default function Page() {
  return <MethodView />;
}
