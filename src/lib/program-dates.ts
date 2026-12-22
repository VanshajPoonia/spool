import type { LfxMilestone } from "./feeds";
import { GSOC_PHASES } from "./gsoc-phases";
import type { Gsoc, Milestone, Programs, YC } from "./programs";
import { fmtDate } from "./time";

const DAY = 86400000;

// GSoC and LFX dates carry a zone and are read in UTC, as the pages print them. A date without one is on your own calendar.
const zoned = (iso: string) => /(Z|[+-]\d\d:?\d\d)$/.test(iso);
const midnight = (t: number, utc: boolean) => {
  const d = new Date(t);
  return utc ? new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

/** The calendar day a date falls on, as midnight where you are. */
export const calendarDay = (iso: string) => midnight(Date.parse(iso), zoned(iso));

/** Calendar days to go: 0 today, 1 tomorrow, below 0 once it has passed. */
export const daysUntil = (iso: string, now: number) => Math.round((calendarDay(iso).getTime() - midnight(now, zoned(iso)).getTime()) / DAY);

export const inDays = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);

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
export function ycDeadline(yc: Pick<YC, "batch" | "deadline">, now: number): string | null {
  const day = parseMonthDay(yc.deadline, now);
  if (!day) return null;
  const m = yc.batch.toLowerCase().match(/^(winter|spring|summer|fall) (\d{4})$/);
  const year = m ? Number(m[2]) - (day.getMonth() > SEASON_START[m[1]] ? 1 : 0) : day.getFullYear();
  return `${year}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}T23:59:00`;
}

/** Closed once YC says so, or a day after its date: 8pm Pacific is already the next day in most of the world. */
export function ycClosed(yc: YC, now: number | null) {
  const day = now === null ? null : ycDeadline(yc, now);
  return yc.afterDeadline || (!!day && daysUntil(day, now!) < -1);
}

/** Days until YC closes, or null once its date has passed. */
export function ycDays(yc: YC, now: number) {
  const day = ycDeadline(yc, now);
  const days = day && !yc.afterDeadline ? daysUntil(day, now) : -1;
  return days < 0 ? null : days;
}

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
  return `${x.text} ${fmtDate(x.date)}${days === null ? "" : `, ${inDays(days)}`}`;
}
