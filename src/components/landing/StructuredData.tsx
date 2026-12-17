import { SITE } from "@/lib/site";

// Only what the landing page says. The page names no maker, so there is no publisher.
const data = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  "@id": `${SITE}/#app`,
  name: "Spool",
  url: `${SITE}/`,
  description:
    "Track your PRs, issues, review requests and mentions across GitHub in one bay, sorted by who owes the next reply.",
  applicationCategory: "DeveloperApplication",
  featureList: [
    "One list of PRs, issues, review requests and mentions from every repo you touch",
    "Each thread sorted by whose move it is",
    "Days of silence counted on every thread",
    "Fresh repos in the topics you follow",
    "GSoC, YC and Product Hunt dates",
    "Read-only toward GitHub. Your token stays in this browser.",
  ],
};

export function StructuredData() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
