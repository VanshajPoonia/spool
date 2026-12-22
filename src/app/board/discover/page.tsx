import type { Metadata } from "next";
import { DiscoverView } from "@/components/app/DiscoverView";
import { SubNav } from "@/components/app/SubNav";

export const metadata: Metadata = {
  title: "Discover · Spool",
  description: "Young repos and good first issues in the languages you know.",
};

export default function DiscoverPage() {
  return (
    <>
      <SubNav group="find" />
      <DiscoverView />
    </>
  );
}
