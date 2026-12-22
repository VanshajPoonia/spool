import assert from "node:assert/strict";
import { test } from "node:test";
import { inDays, orgDeadlines, programDeadlines, upcoming } from "../src/lib/deadlines";
import { toIcs } from "../src/lib/ics";
import type { OrgPlan } from "../src/lib/orgs";
import { contributorDates, dateLine, ycClosed, ycDeadline, type ProgramDates } from "../src/lib/program-dates";
import type { Programs } from "../src/lib/programs";

const org = (owner: string, nextDate: string | null, status: OrgPlan["status"] = "active"): OrgPlan => ({ owner, goal: "job", status, next: "Next step", nextDate, notes: "", links: "", addedAt: "" });

test("org dates count calendar days, so later today reads today", () => {
  const now = new Date(2026, 10, 16, 9, 0).getTime();
  const list = upcoming(orgDeadlines([org("a", "2026-11-16"), org("b", "2026-11-17"), org("c", "2026-12-20"), org("d", "2026-11-18", "hold")]), now);
  assert.deepEqual(
    list.map((d) => [d.label, inDays(d.days)]),
    [
      ["a", "today"],
      ["b", "tomorrow"],
    ],
  );
});

test("only followed program dates, and LFX opens and closes", () => {
  const data = {
    gsoc: null,
    yc: { batch: "Winter 2027", deadline: "November 2", decisions: "December 11", afterDeadline: true, applyUrl: "" },
    launches: [],
    lfx: [{ id: "2027-01", label: "2027 Term 1, Mar to May", url: "u", milestones: [{ name: "apply", label: "Mentee applications", start: "2027-02-03", end: "2027-02-16" }] }],
    news: [],
    ycOpen: null,
    fetchedAt: "",
  } as Programs;
  const now = Date.parse("2027-01-20T12:00:00Z");
  assert.deepEqual(programDeadlines(data, [], now), []);
  // Settings saved before Hacktoberfest left still hold its key.
  assert.deepEqual(programDeadlines(data, ["hacktoberfest"], now), []);
  const keys = programDeadlines(data, ["lfx:apply", "yc"], now).map((d) => d.key);
  assert.deepEqual(keys, ["lfx:2027-01:apply:start", "lfx:2027-01:apply:end"]);
});

test("a passed YC deadline stays in its own year", () => {
  const day = (batch: string, deadline: string, now: Date) => {
    const d = ycDeadline({ batch, deadline }, now.getTime());
    return d && [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  };
  assert.deepEqual(day("Spring 2027", "February 15", new Date(2027, 1, 18)), [2027, 2, 15]);
  assert.deepEqual(day("Spring 2027", "February 15", new Date(2026, 11, 22)), [2027, 2, 15]);
  assert.deepEqual(day("Winter 2027", "November 2", new Date(2026, 11, 22)), [2026, 11, 2]);

  const yc = { batch: "Spring 2027", deadline: "February 15", decisions: "March 20", afterDeadline: false, applyUrl: "" };
  assert.deepEqual([new Date(2027, 1, 15, 12), new Date(2027, 1, 16, 12)].map((d) => ycClosed(yc, d.getTime())), [false, true]);
  assert.equal(ycClosed({ ...yc, afterDeadline: true }, null), true);
});

const season: ProgramDates = {
  gsoc: [
    ["org_application_start", "2027-01-18"],
    ["org_announce_public", "2027-02-18"],
    ["contributor_proposals_open", "2027-03-15"],
    ["proposal_deadline", "2027-03-30"],
    ["project_announce_public", "2027-04-29"],
  ].map(([name, day]) => ({ name, label: name, date: `${day}T18:00:00Z` })),
  lfx: [
    { name: "proposals", label: "Project proposals", start: "2027-01-05", end: "2027-01-26" },
    { name: "apply", label: "Mentee applications", start: "2027-02-03", end: "2027-02-16" },
  ],
  at: "2026-12-22T06:00:00Z",
};

test("the next date is one a contributor can act on", () => {
  const next = (day: string) => {
    const now = Date.parse(`${day}T12:00:00Z`);
    const x = contributorDates(season, now)[0];
    return x ? dateLine(x, now) : null;
  };
  assert.equal(next("2026-12-28"), "LFX Mentorship applications open Feb 3, in 37 days");
  assert.equal(next("2027-02-02"), "LFX Mentorship applications open Feb 3, in 1 day");
  assert.equal(next("2027-02-10"), "LFX Mentorship applications close Feb 16, in 7 days");
  assert.equal(next("2027-02-17"), "GSoC names its organisations Feb 18, in 2 days");
  assert.equal(next("2027-03-01"), "GSoC proposals open Mar 15, in 15 days");
  assert.equal(next("2027-03-20"), "GSoC proposals close Mar 30, in 11 days");
  assert.equal(next("2027-03-31"), null);
  assert.equal(dateLine(contributorDates(season, Date.parse(season.at))[0], null), "LFX Mentorship applications open Feb 3");
});

test("the calendar file escapes, folds and keeps stable IDs", () => {
  const ics = toIcs([{ key: "org:o", label: "openwisp", date: "2026-11-21T00:00:00", detail: "Ask; then, if quiet, ping\nchat", href: "https://example.com/" + "x".repeat(90) }], Date.parse("2026-11-16T12:00:00Z"));
  assert.match(ics, /DESCRIPTION:Ask\\; then\\, if quiet\\, ping\\nchat/);
  assert.match(ics, /UID:org:o-20261121@spool\.vanshajpoonia\.com/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261121\r\nDTEND;VALUE=DATE:20261122/);
  assert.ok(ics.split("\r\n").every((l) => l.length <= 75));
});
