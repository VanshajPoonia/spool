import type { Metadata } from "next";
import { PlanView } from "@/components/app/PlanView";

export const metadata: Metadata = {
  title: "Plan · Spool",
  description: "Your open source tasks and watched threads on a board of columns, with the next one to work on.",
};

export default function PlanPage() {
  return <PlanView />;
}
