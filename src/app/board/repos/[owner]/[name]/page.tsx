import type { Metadata } from "next";
import { Suspense } from "react";
import { GitHubOnly } from "@/components/app/ConnectPanel";
import { RepoTimetable } from "@/components/app/RepoTimetable";

export const metadata: Metadata = {
  title: "Repo report · Spool",
  description: "Can someone from outside land work in this repo?",
};

export default function RepoPage() {
  return (
    <Suspense>
      <GitHubOnly what="repos">
        <RepoTimetable />
      </GitHubOnly>
    </Suspense>
  );
}
