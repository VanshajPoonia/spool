import type { Metadata } from "next";
import { GitHubOnly } from "@/components/app/ConnectPanel";
import { ReposView } from "@/components/app/ReposView";
import { SubNav } from "@/components/app/SubNav";

export const metadata: Metadata = {
  title: "Repos · Spool",
  description: "The repos you have contributed to and what landed there.",
};

export default function ReposPage() {
  return (
    <>
      <SubNav group="repos" />
      <GitHubOnly what="repos">
        <ReposView />
      </GitHubOnly>
    </>
  );
}
