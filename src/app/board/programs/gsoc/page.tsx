import type { Metadata } from "next";
import { GsocView } from "@/components/app/GsocView";
import { getGsocBrowser } from "@/lib/programs";

export const metadata: Metadata = {
  title: "GSoC organisations · Spool",
  description: "The organisations in Google Summer of Code, this year's and earlier ones. Search them, filter by program and save the ones you like.",
};

export default async function GsocPage() {
  const data = await getGsocBrowser();
  return <GsocView data={data} />;
}
