import type { LfxMilestone } from "./feeds";
import { GSOC_PHASES } from "./gsoc-phases";
import type { Gsoc, Milestone, Programs, YC } from "./programs";
import { fmtDate } from "./time";

const DAY = 86400000;

export function daysUntil(iso: string, now: number) {
  return Math.ceil((Date.parse(iso) - now) / DAY);
}

export function gsocPhase(phase: string) {
  return GSOC_PHASES[phase] ?? phase.replace(/_/g, " ").toUpperCase();
}

const STATIONS: Record<string, string> = {
  prog_announce: "Announced",
  org_application_start: "Orgs apply",
  org_announce_public: "Orgs out",
  contributor_proposals_open: "Proposals open",
  proposal_deadline: "Proposals due",
  project_announce_public: "Projects out",
  project_work_start: "Coding starts",
  program_end: "Program ends",
};

export function gsocStations(g: Pick<Gsoc, "milestones">) {
  return g.milestones
    .filter((m) => STATIONS[m.name])
    .map((m) => ({ ...m, short: STATIONS[m.name] }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function gsocNext(g: Gsoc, now: number) {
  const st = gsocStations(g).find((m) => Date.parse(m.date) > now);
  return st ? { name: st.name, label: st.short, date: st.date } : null;
}

/** The next few dates Google has published for a season, or null when none is ahead. */
export function gsocDatesText(g: Pick<Gsoc, "year" | "milestones">, now: number) {
  const ahead = gsocStations(g).filter((m) => Date.parse(m.date) > now).slice(0, 4);
  return ahead.length ? `Next dates for ${g.year} from Google: ${ahead.map((m) => `${m.short.toLowerCase()} ${fmtDate(m.date)}`).join(", ")}.` : null;
}

/** What to say while a season has dates but no organisations. */
export function orgsOutText(g: Pick<Gsoc, "year" | "milestones">, now: number) {
  const out = g.milestones.find((m) => m.name === "org_announce_public");
  return out && Date.parse(out.date) > now ? `Google names the ${g.year} organisations on ${fmtDate(out.date)}.` : `The ${g.year} organisations aren’t in yet.`;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/* "November 2" -> the next such date from `from`. */
function parseMonthDay(text: string, from: number) {
  const m = text.trim().toLowerCase().match(/^([a-z]+)\s+(\d{1,2})/);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1]);
  if (mi < 0) return null;
  const day = Number(m[2]);
  const y = new Date(from).getFullYear();
  const cands = [y - 1, y, y + 1].map((yy) => new Date(yy, mi, day, 23, 59));
  return cands.find((d) => d.getTime() >= from - DAY) ?? cands[2];
}

const SEASON_START: Record<string, number> = { winter: 0, spring: 2, summer: 5, fall: 8 };

/* YC prints a day with no year. The batch name has it, so a passed deadline stays passed instead of moving on a year. */
export function ycDeadline(yc: Pick<YC, "batch" | "deadline">, now: number): Date | null {
  const day = parseMonthDay(yc.deadline, now);
  const m = yc.batch.toLowerCase().match(/^(winter|spring|summer|fall) (\d{4})$/);
  if (!day || !m) return day;
  day.setFullYear(Number(m[2]) - (day.getMonth() > SEASON_START[m[1]] ? 1 : 0));
  return day;
}

/** Closed once YC says so or its day has passed, whichever Spool sees first. */
export const ycClosed = (yc: YC, now: number | null) => yc.afterDeadline || (now !== null && (ycDeadline(yc, now)?.getTime() ?? now) < now);

/** What the hero, the schedule and the footer need, without the 183 organisations. */
export type ProgramDates = { gsoc: Milestone[]; lfx: LfxMilestone[]; at: string };
export const programDates = (p: Programs): ProgramDates => ({ gsoc: p.gsoc?.milestones ?? [], lfx: p.lfx.flatMap((t) => t.milestones), at: p.fetchedAt });

export type ContributorDate = { program: "GSoC" | "LFX Mentorship"; text: string; short: string; date: string };

const GSOC_DATES: Record<string, [string, string]> = {
  org_announce_public: ["GSoC names its organisations", "GSOC ORGS OUT"],
  contributor_proposals_open: ["GSoC proposals open", "GSOC PROPOSALS OPEN"],
  proposal_deadline: ["GSoC proposals close", "GSOC PROPOSALS CLOSE"],
};

/** Dates a contributor can act on, soonest first. Orgs applying and YC are for other people. */
export function contributorDates(d: ProgramDates, now: number): ContributorDate[] {
  const out: ContributorDate[] = gsocStations({ milestones: d.gsoc }).flatMap((m) => {
    const say = GSOC_DATES[m.name];
    return say ? [{ program: "GSoC" as const, text: say[0], short: say[1], date: m.date }] : [];
  });
  for (const m of d.lfx) {
    if (m.name !== "apply") continue;
    const lfx = { program: "LFX Mentorship" as const };
    out.push({ ...lfx, text: "LFX Mentorship applications open", short: "LFX APPLICATIONS OPEN", date: `${m.start}T00:00:00Z` });
    if (m.end) out.push({ ...lfx, text: "LFX Mentorship applications close", short: "LFX APPLICATIONS CLOSE", date: `${m.end}T23:59:00Z` });
  }
  return out.filter((x) => Date.parse(x.date) > now).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

/** "LFX Mentorship applications open Feb 3, in 37 days". Without a clock yet it stops at the date. */
export function dateLine(x: ContributorDate, now: number | null) {
  const days = now ? daysUntil(x.date, now) : null;
  return `${x.text} ${fmtDate(x.date)}${days === null ? "" : `, in ${days} ${days === 1 ? "day" : "days"}`}`;
}

export function hacktoberfest(now: number) {
  const d = new Date(now);
  const y = d.getFullYear();
  const start = new Date(y, 9, 1);
  const end = new Date(y, 9, 31, 23, 59);
  if (now >= start.getTime() && now <= end.getTime()) {
    return { year: y, live: true, days: Math.ceil((end.getTime() - now) / DAY) };
  }
  const nextStart = now < start.getTime() ? start : new Date(y + 1, 9, 1);
  return { year: nextStart.getFullYear(), live: false, days: Math.ceil((nextStart.getTime() - now) / DAY) };
}
