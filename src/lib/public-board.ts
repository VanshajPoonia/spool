/*
 * A contributor's open PRs from a username alone: public data, read from this browser without a token.
 * Four searches say what is failing, approved or sent back. A few thread reads say who spoke last.
 */

import { isHuman } from "./classify";
import { GitHubError, guestGet, guestLeft, guestSearch, lastPage, type RawNode, type Source } from "./github";
import { paceOf, type MergedPr, type Pace } from "./pace";
import { paceStore, readUsage, savePace, windowLeft } from "./store";

const DAY = 86400000;
/** GitHub allows 60 reads an hour per network. One visit reads this many threads at most, with two calls for a long one. */
export const READ_MAX = 12;
/** PRs nobody has touched for longer than this are counted, not suggested. */
export const COLD_DAYS = 90;

type RestUser = { login: string; type?: string } | null;
export type RestPr = {
  node_id: string;
  number: number;
  title: string;
  html_url: string;
  repository_url: string;
  user: RestUser;
  comments: number;
  created_at: string;
  updated_at: string;
  draft?: boolean;
};
export type RestThreadEvent = {
  event?: string;
  created_at?: string;
  submitted_at?: string;
  state?: string;
  user?: RestUser;
  committer?: { date?: string } | null;
};

export type PublicPr = {
  node: RawNode & { sources: Source[] };
  /** its timeline was read, so "who spoke last" is known */
  read: boolean;
};
export type PublicBoard = {
  login: string;
  at: string;
  /** open PRs on other people's repos; more than `prs` holds when there are over 100 */
  total: number;
  prs: PublicPr[];
  /** searches GitHub didn't answer in full, in words */
  missing: string[];
  /** GitHub's hourly allowance ran out before every chosen thread was read */
  limited: boolean;
  /** chosen threads GitHub gave no answer for, such as when the connection dropped */
  failed: number;
};
type Flags = { changes: boolean; approved: boolean; failing: boolean };

const actor = (u: RestUser | undefined) => (u ? { __typename: u.type === "Bot" ? "Bot" : "User", login: u.login } : null);

/** A search result and its timeline, in the shape the board's classifier reads. */
export function toNode(p: RestPr, flags: Flags, events: RestThreadEvent[] | null): PublicPr["node"] {
  const list = events ?? [];
  const comments = list.filter((e) => e.event === "commented" && e.created_at).map((e) => ({ author: actor(e.user), createdAt: e.created_at! }));
  const reviews = list
    .filter((e) => e.event === "reviewed" && e.submitted_at)
    .map((e) => ({ author: actor(e.user), state: (e.state ?? "").toUpperCase(), submittedAt: e.submitted_at! }));
  const pushed = list
    .flatMap((e) => (e.event === "committed" && e.committer?.date ? [e.committer.date] : []))
    .sort()
    .at(-1);
  return {
    __typename: "PullRequest",
    id: p.node_id,
    number: p.number,
    title: p.title,
    url: p.html_url,
    state: "OPEN",
    isDraft: !!p.draft,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    closedAt: null,
    mergedAt: null,
    reviewDecision: flags.changes ? "CHANGES_REQUESTED" : flags.approved ? "APPROVED" : null,
    author: actor(p.user),
    repository: { nameWithOwner: p.repository_url.split("/repos/")[1] ?? "", isPrivate: false, stargazerCount: 0, primaryLanguage: null },
    // Only people count for "who spoke last", so bots can't push them out of the last three.
    comments: { totalCount: p.comments, nodes: comments.filter((c) => isHuman(c.author)).slice(-3) },
    reviews: { nodes: reviews.filter((r) => isHuman(r.author)).slice(-3) },
    commits: { nodes: [{ commit: { committedDate: pushed ?? p.created_at, statusCheckRollup: flags.failing ? { state: "FAILURE" } : null } }] },
    labels: { nodes: [] },
    sources: ["mine"],
  };
}

export const isCold = (iso: string, now: number) => now - Date.parse(iso) > COLD_DAYS * DAY;
export const isFailing = (n: RawNode) => n.commits?.nodes[0]?.commit.statusCheckRollup?.state === "FAILURE";

/* Which threads to spend reads on: sent back first, then the newest, with a third kept for the ones gone quiet. */
export function pickReads(prs: PublicPr[], staleDays: number, now: number, max = READ_MAX): PublicPr[] {
  const open = prs
    .filter(({ node, read }) => !read && !node.isDraft && !isFailing(node) && !isCold(node.updatedAt, now))
    .sort((a, b) => b.node.updatedAt.localeCompare(a.node.updatedAt));
  const sentBack = (p: PublicPr) => p.node.reviewDecision === "CHANGES_REQUESTED";
  const isQuiet = (p: PublicPr) => now - Date.parse(p.node.updatedAt) >= staleDays * DAY;
  const back = open.filter(sentBack).slice(0, max);
  const recent = open.filter((p) => !sentBack(p) && !isQuiet(p));
  const quiet = open.filter((p) => !sentBack(p) && isQuiet(p));
  const left = max - back.length;
  const newest = recent.slice(0, left - Math.min(quiet.length, Math.ceil(left / 3)));
  return [...back, ...newest, ...quiet.slice(0, left - newest.length)];
}

async function searchPrs<T = RestPr>(q: string) {
  const res = await guestSearch(`/search/issues?q=${encodeURIComponent(q)}&per_page=100&sort=updated&order=desc`);
  if (res.status === 422) throw new GitHubError("GitHub has no public account with that username.", 422);
  if (!res.ok) throw new GitHubError(`GitHub answered ${res.status}. Try again in a minute.`, res.status);
  return (await res.json()) as { total_count: number; incomplete_results: boolean; items: T[] };
}

const GONE = [404, 410, 451];
async function getEvents(path: string): Promise<{ events: RestThreadEvent[]; last: number } | null> {
  const res = await guestGet(path);
  if (GONE.includes(res.status)) return null;
  if (!res.ok) throw new GitHubError(`GitHub answered ${res.status}.`, res.status);
  return { events: (await res.json()) as RestThreadEvent[], last: lastPage(res.headers.get("link")) };
}

/* A long thread's newest events sit on its last page. If pages were skipped and no person is on it, who spoke last is unknown. */
async function readThread(repo: string, number: number): Promise<RestThreadEvent[] | null> {
  const path = `/repos/${repo}/issues/${number}/timeline?per_page=100`;
  const first = await getEvents(path);
  if (!first || first.last === 1) return first?.events ?? null;
  const end = await getEvents(`${path}&page=${first.last}`);
  if (!end) return null;
  const person = end.events.some((e) => (e.event === "commented" || e.event === "reviewed") && isHuman(actor(e.user)));
  return first.last === 2 || person ? [...first.events, ...end.events] : null;
}

type Options = {
  staleDays: number;
  /** the last result for this browser: threads that haven't changed since cost no read */
  previous?: PublicBoard | null;
  onProgress?: (read: number, of: number) => void;
  /** stops the reads that haven't started, for a visitor who left */
  signal?: AbortSignal;
  now?: number;
};

export async function fetchPublicBoard(login: string, { staleDays, previous, onProgress, signal, now = Date.now() }: Options): Promise<PublicBoard> {
  const base = `is:pr is:open author:${login} -user:${login} archived:false`;
  const [all, ...flagged] = await Promise.allSettled([
    searchPrs(base),
    searchPrs(`${base} review:changes_requested`),
    searchPrs(`${base} review:approved`),
    searchPrs(`${base} status:failure`),
  ]);
  if (all.status === "rejected") throw all.reason;
  const words = ["changes requested", "approvals", "failing checks"];
  const missing = flagged.flatMap((r, i) => (r.status === "rejected" || r.value.incomplete_results ? [words[i]] : []));
  if (all.value.incomplete_results) missing.unshift("some open PRs");
  const [changes, approved, failing] = flagged.map((r) => new Set(r.status === "fulfilled" ? r.value.items.map((p) => p.node_id) : []));
  const flagsOf = (id: string): Flags => ({ changes: changes.has(id), approved: approved.has(id), failing: failing.has(id) });

  const items = new Map(all.value.items.map((p) => [p.node_id, p]));
  const before = new Map((previous?.login === login ? previous.prs : []).filter((p) => p.read).map((p) => [p.node.id, p.node]));
  const prs = all.value.items.map((p): PublicPr => {
    const node = toNode(p, flagsOf(p.node_id), null);
    const old = before.get(node.id);
    if (!old || old.updatedAt !== node.updatedAt) return { node, read: false };
    // Unchanged since the last visit: keep who said what, with today's review and check state.
    node.comments = old.comments;
    node.reviews = old.reviews;
    node.commits!.nodes[0].commit.committedDate = old.commits!.nodes[0].commit.committedDate;
    return { node, read: true };
  });

  const want = pickReads(prs, staleDays, now);
  const allowed = want.slice(0, guestLeft(now)?.remaining ?? want.length);
  let refused = false;
  let failed = 0;
  let tried = 0;
  onProgress?.(0, allowed.length);
  while (tried < allowed.length && !refused) {
    signal?.throwIfAborted();
    const batch = allowed.slice(tried, tried + 4);
    const results = await Promise.allSettled(batch.map((p) => readThread(p.node.repository.nameWithOwner, p.node.number)));
    results.forEach((r, j) => {
      const p = batch[j];
      if (r.status === "rejected") {
        if (r.reason instanceof GitHubError && (r.reason.status === 403 || r.reason.status === 429)) refused = true;
        else failed++;
        return;
      }
      if (!r.value) return;
      p.node = toNode(items.get(p.node.id)!, flagsOf(p.node.id), r.value);
      p.read = true;
    });
    tried += batch.length;
    onProgress?.(tried, allowed.length);
    if (!refused && results.every((r) => r.status === "rejected")) {
      // Nothing got through, so asking for the rest would only keep the visitor waiting.
      failed += allowed.length - tried;
      break;
    }
  }
  const limited = refused || allowed.length < want.length;
  return { login, at: new Date(now).toISOString(), total: all.value.total_count, prs, missing, limited, failed };
}

/* One search. A search GitHub cut short isn't kept, because the median of part of it could be anything. */
async function fetchPace(repo: string, now: number): Promise<Pace | null> {
  const since = new Date(now - COLD_DAYS * DAY).toISOString().slice(0, 10);
  const res = await searchPrs<MergedPr>(`repo:${repo} is:pr is:merged merged:>${since}`);
  if (res.incomplete_results) return null;
  const found = paceOf(res.items);
  const pace: Pace | null = found && res.total_count > res.items.length ? { ...found, capped: true } : found;
  savePace(repo, { at: new Date(now).toISOString(), pace });
  return pace;
}

type PaceOptions = { now?: number; signal?: AbortSignal; onPace: (repo: string, pace: Pace) => void };

/** What reading a board takes. Without them a red check goes unseen and the move is wrong. */
const BOARD_SEARCHES = 4;

/* One repo at a time, kept for a day. The next board keeps its searches, and the first refusal ends the asking. */
export async function fetchPaces(repos: string[], { now = Date.now(), signal, onPace }: PaceOptions) {
  let refused = false;
  for (const repo of new Set(repos)) {
    if (signal?.aborted) return;
    const kept = paceStore.read()[repo.toLowerCase()];
    let pace = kept && now - Date.parse(kept.at) < DAY ? kept.pace : undefined;
    if (pace === undefined) {
      if (refused || (windowLeft(readUsage()["guest:search"], now)?.remaining ?? Infinity) <= BOARD_SEARCHES) continue;
      try {
        pace = await fetchPace(repo, now);
      } catch (e) {
        // No line is how a failure looks here. Only a refusal changes what is asked next.
        refused = e instanceof GitHubError && (e.status === 403 || e.status === 429);
        continue;
      }
    }
    if (pace && !signal?.aborted) onPace(repo, pace);
  }
}
