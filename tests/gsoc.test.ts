import assert from "node:assert/strict";
import { test } from "node:test";
import { newestList, orgList } from "../src/lib/gsoc";
import { gsocDatesText, gsocPhase, orgsOutText } from "../src/lib/program-dates";

const load = (lists: Record<string, string[] | null>) => async (y: string) => lists[y] ?? null;

test("a year with dates but no organisations keeps the last list, and the new one takes over by itself", async () => {
  assert.deepEqual(await newestList(["2027", "2026", "2025"], load({ "2027": [], "2026": ["a", "b"], "2025": ["c"] })), { year: "2026", orgs: ["a", "b"] });
  assert.deepEqual(await newestList(["2027", "2026"], load({ "2027": ["n"], "2026": ["a", "b"] })), { year: "2027", orgs: ["n"] });
});

test("a list that fails is never passed off as empty", async () => {
  assert.equal(await newestList(["2027", "2026"], load({ "2027": null, "2026": ["a"] })), null);
  assert.equal(await newestList(["2027", "2026", "2025"], load({ "2027": [], "2026": null, "2025": ["c"] })), null);
  assert.equal(await newestList(["2027"], load({ "2027": [] })), null);
  assert.deepEqual(
    ["2027", "2026", null].map((orgYear) => orgList({ year: "2027", orgYear })),
    ["out", "earlier", "failed"],
  );
});

const season = {
  year: "2027",
  milestones: [
    ["proposal_deadline", "2027-03-30"],
    ["prog_announce", "2026-12-09"],
    ["org_application_start", "2027-01-18"],
    ["org_application_deadline", "2027-02-02"],
    ["org_announce_public", "2027-02-18"],
    ["contributor_proposals_open", "2027-03-15"],
    ["project_announce_public", "2027-04-29"],
  ].map(([name, day]) => ({ name, label: name, date: `${day}T18:00:00Z` })),
};

test("only dates still ahead are shown, soonest first", () => {
  assert.equal(gsocDatesText(season, Date.parse("2027-01-01T12:00:00Z")), "Next dates for 2027 from Google: orgs apply Jan 18, orgs out Feb 18, proposals open Mar 15, proposals due Mar 30.");
  assert.equal(gsocDatesText(season, Date.parse("2027-04-01T12:00:00Z")), "Next dates for 2027 from Google: projects out Apr 29.");
  assert.equal(gsocDatesText(season, Date.parse("2027-12-01T12:00:00Z")), null);
});

test("the wait for organisations names the day only while it's ahead", () => {
  assert.equal(orgsOutText(season, Date.parse("2027-01-01T12:00:00Z")), "Google names the 2027 organisations on Feb 18.");
  assert.equal(orgsOutText(season, Date.parse("2027-02-18T19:00:00Z")), "The 2027 organisations aren’t in yet.");
  assert.equal(orgsOutText({ year: "2028", milestones: [] }, 0), "The 2028 organisations aren’t in yet.");
});

test("every phase name Google uses reads as whole words, and so does a new one", () => {
  const names = [
    ["draft", "NOT ANNOUNCED"],
    ["program_created", "NOT ANNOUNCED"],
    ["program_announce", "ANNOUNCED"],
    ["org_application_open", "ORGS APPLY"],
    ["org_application_approval", "ORG REVIEW"],
    ["orgs_notified", "ORGS TOLD"],
    ["orgs_announced", "ORGS OUT"],
    ["proposal_open", "PROPOSALS OPEN"],
    ["proposal_ranking", "REVIEWING"],
    ["slot_allocation", "SHARING SLOTS"],
    ["slot_allocation_closed", "SLOTS SET"],
    ["projects_announced", "PROJECTS SET"],
    ["projects_public", "PROJECTS OUT"],
    ["project_work", "CODING"],
    ["program_complete", "COMPLETE"],
    ["program_archived", "ENDED"],
  ];
  assert.deepEqual(names.map(([n]) => [n, gsocPhase(n)]), names);
  assert.equal(gsocPhase("org_mentor_signup"), "ORG MENTOR SIGNUP");
});
