import type { Metadata } from "next";
import { GitHubOnly } from "@/components/app/ConnectPanel";
import { FollowingView } from "@/components/app/FollowingView";
import { SubNav } from "@/components/app/SubNav";

export const metadata: Metadata = {
  title: "Following · Spool",
  description: "New issues from the repos, orgs and maintainers you follow.",
};

export default function FollowingPage() {
  return (
    <>
      <SubNav group="find" />
      <GitHubOnly what="following">
        <FollowingView />
      </GitHubOnly>
    </>
  );
}
