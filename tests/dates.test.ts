import assert from "node:assert/strict";
import { test } from "node:test";
import { inDays, orgDeadlines, programDeadlines, upcoming } from "../src/lib/deadlines";
import { toIcs } from "../src/lib/ics";
import type { OrgPlan } from "../src/lib/orgs";
import { contributorDates, dateLine, daysUntil, programDates, ycClosed, ycDays, ycDeadline, type ProgramDates } from "../src/lib/program-dates";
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
    const d = new Date(ycDeadline({ batch, deadline }, now.getTime()) ?? NaN);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  };
  assert.deepEqual(day("Spring 2027", "February 15", new Date(2027, 1, 18)), [2027, 2, 15]);
  assert.deepEqual(day("Spring 2027", "February 15", new Date(2026, 11, 22)), [2027, 2, 15]);
  assert.deepEqual(day("Winter 2027", "November 2", new Date(2026, 11, 22)), [2026, 11, 2]);
  assert.deepEqual(day("Summer 2027", "May 4", new Date(2027, 4, 9)), [2027, 5, 4]);
  assert.deepEqual(day("Fall 2027", "August 4", new Date(2027, 7, 9)), [2027, 8, 4]);

  const yc = { batch: "Spring 2027", deadline: "February 15", decisions: "March 20", afterDeadline: false, applyUrl: "" };
  // YC closes at 8pm Pacific, which is already the 16th in most of the world.
  assert.deepEqual([15, 16, 17].map((d) => ycClosed(yc, new Date(2027, 1, d, 12).getTime())), [false, false, true]);
  assert.deepEqual([1, 14, 15, 16, 17].map((d) => ycDays(yc, new Date(2027, 1, d, 9).getTime())), [14, 1, 0, null, null]);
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
  assert.equal(next("2027-02-02"), "LFX Mentorship applications open Feb 3, tomorrow");
  assert.equal(next("2027-02-10"), "LFX Mentorship applications close Feb 16, in 6 days");
  assert.equal(next("2027-02-16"), "LFX Mentorship applications close Feb 16, today");
  assert.equal(next("2027-02-17"), "GSoC names its organisations Feb 18, tomorrow");
  assert.equal(next("2027-03-01"), "GSoC proposals open Mar 15, in 14 days");
  assert.equal(next("2027-03-20"), "GSoC proposals close Mar 30, in 10 days");
  assert.equal(next("2027-03-31"), null);
  assert.equal(dateLine(contributorDates(season, Date.parse(season.at))[0], null), "LFX Mentorship applications open Feb 3");
});

const programs = {
  gsoc: { year: "2027", milestones: season.gsoc },
  yc: { batch: "Spring 2027", deadline: "February 15", decisions: "March 20", afterDeadline: false, applyUrl: "a" },
  launches: [],
  lfx: [
    { id: "1", label: "2027 Term 1", url: "u", milestones: season.lfx.slice(0, 1) },
    { id: "2", label: "2027 Term 2", url: "u", milestones: season.lfx.slice(1) },
  ],
  news: [],
  ycOpen: null,
  fetchedAt: season.at,
} as unknown as Programs;

test("the dates handed to the page keep every LFX term", () => {
  assert.deepEqual(programDates(programs), season);
  assert.deepEqual(programDates({ ...programs, gsoc: null }).gsoc, []);
});

test("the pages, the Today strip and the calendar name the same day and count the same, wherever you are", (t) => {
  const zone = process.env.TZ;
  t.after(() => (zone === undefined ? delete process.env.TZ : (process.env.TZ = zone)));
  const now = Date.parse("2027-02-11T01:00:00Z");
  for (const tz of ["America/Los_Angeles", "Asia/Kolkata", "Pacific/Kiritimati"]) {
    process.env.TZ = tz;
    const list = upcoming(programDeadlines(programs, ["yc", "lfx:apply", "gsoc:org_announce_public"], now), now);
    assert.deepEqual(list.filter((d) => d.key !== "yc").map((d) => [d.key, d.days]), [["lfx:2:apply:end", 5], ["gsoc:org_announce_public", 7]], tz);
    const yc = list.find((d) => d.key === "yc")!;
    // YC's day is counted on your own calendar, where it is still the 10th in California.
    assert.equal(yc.days, tz === "America/Los_Angeles" ? 5 : 4, tz);
    assert.equal(ycDays(programs.yc!, now), yc.days, tz);
    assert.equal(daysUntil("2027-02-18T18:00:00Z", now), 7, tz);
    const ics = toIcs(list, now);
    for (const day of ["20270215", "20270216", "20270218"]) assert.ok(ics.includes(`DTSTART;VALUE=DATE:${day}`), `${tz} ${day}`);
  }
});

test("the calendar file escapes, folds and keeps stable IDs", () => {
  const ics = toIcs([{ key: "org:o", label: "openwisp", date: "2026-11-21T00:00:00", detail: "Ask; then, if quiet, ping\nchat", href: "https://example.com/" + "x".repeat(90) }], Date.parse("2026-11-16T12:00:00Z"));
  assert.match(ics, /DESCRIPTION:Ask\\; then\\, if quiet\\, ping\\nchat/);
  assert.match(ics, /UID:org:o-20261121@spool\.vanshajpoonia\.com/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261121\r\nDTEND;VALUE=DATE:20261122/);
  assert.ok(ics.split("\r\n").every((l) => l.length <= 75));
});
