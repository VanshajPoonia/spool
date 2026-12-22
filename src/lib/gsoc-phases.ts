/*
 * Every phase Google's own site script names, in season order (read 22 December 2026, main.*.js of
 * summerofcode.withgoogle.com). No imports, so scripts/check-sources.mjs can read it too.
 */
export const GSOC_PHASES: Record<string, string> = {
  draft: "NOT ANNOUNCED",
  program_created: "NOT ANNOUNCED",
  program_announce: "ANNOUNCED",
  org_application_open: "ORGS APPLY",
  org_application_approval: "ORG REVIEW",
  orgs_notified: "ORGS TOLD",
  orgs_announced: "ORGS OUT",
  proposal_open: "PROPOSALS OPEN",
  proposal_ranking: "REVIEWING",
  slot_allocation: "SHARING SLOTS",
  slot_allocation_closed: "SLOTS SET",
  projects_announced: "PROJECTS SET",
  projects_public: "PROJECTS OUT",
  project_work: "CODING",
  program_complete: "COMPLETE",
  program_archived: "ENDED",
};
