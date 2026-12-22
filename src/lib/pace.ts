/*
 * "Is this silence normal here?" How long outside PRs took to merge in a repo,
 * counted from the merged PRs GitHub's search returns. Staff and bots are left out.
 */

import { isHuman } from "./classify";

const DAY = 86400000;
const OUTSIDE = new Set(["CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER", "NONE"]);
/** Fewer outside merges than this don't make a median worth quoting. */
export const PACE_MIN = 5;

export type MergedPr = {
  created_at: string;
  author_association: string;
  user: { login: string; type?: string } | null;
  pull_request?: { merged_at: string | null };
};
/** `capped`: the repo merged more than one search returns, so only the latest were counted. */
export type Pace = { merged: number; days: number; capped?: true };

export function paceOf(items: MergedPr[]): Pace | null {
  const days = items
    .filter((p) => p.pull_request?.merged_at && OUTSIDE.has(p.author_association) && isHuman(p.user && { __typename: p.user.type, login: p.user.login }))
    .map((p) => (Date.parse(p.pull_request!.merged_at!) - Date.parse(p.created_at)) / DAY)
    .sort((a, b) => a - b);
  if (days.length < PACE_MIN) return null;
  const mid = Math.floor(days.length / 2);
  return { merged: days.length, days: Math.round(days.length % 2 ? days[mid] : (days[mid - 1] + days[mid]) / 2) };
}

/* Days open are cut to whole days, as in the line above this one. */
const span = (days: number) => (days < 1 ? "less than a day" : days === 1 ? "1 day" : `${days} days`);

export function paceLine(pace: Pace, createdAt: string, now: number) {
  const which = pace.capped ? "Recently merged outside PRs here" : "Outside PRs merged here in the last 90 days";
  return `${which} took a median of ${span(pace.days)}. This one has been open for ${span(Math.floor((now - Date.parse(createdAt)) / DAY))}.`;
}
