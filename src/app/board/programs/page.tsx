import type { Metadata } from "next";
import { ProgramsView } from "@/components/app/ProgramsView";
import { getPrograms } from "@/lib/programs";

export const metadata: Metadata = {
  title: "Programs · Spool",
  description: "GSoC, LFX Mentorship and other programs, with their dates.",
};

export default async function ProgramsPage() {
  const data = await getPrograms();
  return <ProgramsView data={data} />;
}
