import type { Metadata } from "next";
import { OrgsView } from "@/components/app/OrgsView";
import { SubNav } from "@/components/app/SubNav";

export const metadata: Metadata = {
  title: "Orgs · Spool",
  description: "The orgs you are putting time into, with a next step and a date.",
};

export default function OrgsPage() {
  return (
    <>
      <SubNav group="repos" />
      <OrgsView />
    </>
  );
}
