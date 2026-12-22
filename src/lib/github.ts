/*
 * GitHub, read-only, called straight from the browser.
 * The token goes to api.github.com and nowhere else.
 * Without a token (guest mode) the same calls go out unauthenticated, under GitHub's smaller allowance.
 */

import { noteUsage, readUsage, windowLeft, type Who } from "./store";
import { checkNotes, type RawContext } from "./checks";
import { findFirstIssues, pickFirstIssues } from "./first-issues";
import { freeScanQuery, newIssuesQuery, toFollowIssue, type Follow, type FollowIssue, type RawFollowIssue } from "./follow";
import { summarize, type RawRepoCheck, type RepoCheck } from "./outsider";
import { topicQualifier } from "./topics";
import type { LogPr } from "./logbook";
import type { FoundRepo } from "./programs";
import { ASKS, type WatchedIssue } from "./watch";
import { isAdult, youngRepos } from "./young";

const API = "https://api.github.com";

/* Every response carries the caller's remaining allowance; keep the latest so Spool can show it and stay under it. */
function noteRate(res: Response, who: Who) {
  const remaining = res.headers.get("x-ratelimit-remaining");
  const limit = res.headers.get("x-ratelimit-limit");
  const reset = res.headers.get("x-ratelimit-reset");
  const resource = res.headers.get("x-ratelimit-resource");
  if (remaining === null || limit === null || reset === null || !resource) return;
  noteUsage(who, resource, { remaining: Number(remaining), limit: Number(limit), resetAt: new Date(Number(reset) * 1000).toISOString() });
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export const GUEST_HOURLY = 60;

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

/** Nothing came back at all: offline, or a query GitHub dropped after its 10 seconds. */
const NO_ANSWER = 504;

function explain(status: number, fallback: string) {
  if (status === 401) return "GitHub rejected this token. It may have expired or been revoked; paste a new one in Settings.";
  if (status === 403) return "GitHub refused the request. You may have hit the rate limit; it resets within the hour.";
  if (status >= 500) return "GitHub is having trouble right now. Try again in a minute.";
  return fallback;
}

export async function verifyToken(token: string) {
  let res: Response;
  try {
    res = await fetch(`${API}/user`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    });
  } catch {
    throw new GitHubError("Couldn't reach api.github.com. Check your connection and try again.");
  }
  noteRate(res, "token");
  if (!res.ok) throw new GitHubError(explain(res.status, `GitHub answered ${res.status}.`), res.status);
  const u = (await res.json()) as { login: string; name: string | null; avatar_url: string };
  const scopes = (res.headers.get("x-oauth-scopes") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return { login: u.login, name: u.name, avatar: u.avatar_url, scopes };
}

/** `whole` refuses an answer that came back in part, with errors beside the data. */
export async function gql<T>(token: string, query: string, variables: Record<string, unknown> = {}, whole = false, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/graphql`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
      signal,
    });
  } catch {
    // A 502 for a slow query carries no CORS header, so a browser only sees the connection break.
    throw new GitHubError("GitHub didn't answer. Check your connection or try again in a minute.", NO_ANSWER);
  }
  noteRate(res, "token");
  if (!res.ok) throw new GitHubError(explain(res.status, `GitHub answered ${res.status}.`), res.status);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (!json.data || (whole && json.errors?.length)) throw new GitHubError(json.errors?.[0]?.message ?? "GitHub returned no data.");
  return json.data;
}

/* ---------- board query ---------- */

type Actor = { __typename?: string; login: string } | null;

type RawRepo = {
  nameWithOwner: string;
  isPrivate: boolean;
  stargazerCount: number;
  primaryLanguage: { name: string; color: string | null } | null;
};

type RawComment = { author: Actor; createdAt: string };

/** A check on the latest commit that hasn't passed: failed, or still waiting. */
export type CheckNote = { name: string; state: "fail" | "wait"; url: string | null };

/** What the board reads about your own open PRs beyond the search: branch, review threads, bot reviews and checks. */
export type PrDetail = {
  /** GitHub works this out lazily, so UNKNOWN is common and means "not checked yet" */
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  reviews: { author: Actor; state: string; submittedAt: string | null; comments: { totalCount: number } }[];
  threads: { isResolved: boolean; isOutdated: boolean; lastAuthor: Actor }[];
  /** GitHub Actions runs a maintainer has to approve before CI starts */
  ciApproval: boolean;
  checks: CheckNote[];
};

/** What the board reads about an issue you may be taking: your ask, your assignment, and PRs in the repo that reference it. */
export type IssueDetail = {
  askedAt: string | null;
  assignedAt: string | null;
  prs: { number: number; url: string; state: string; author: string | null }[];
};

export type RawNode = {
  __typename: "PullRequest" | "Issue" | "Discussion";
  id: string;
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft?: boolean;
  /** discussions in a Q&A category; null elsewhere */
  isAnswered?: boolean | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt?: string | null;
  reviewDecision?: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  author: Actor;
  repository: RawRepo;
  comments: { totalCount: number; nodes: RawComment[] };
  reviews?: { nodes: { author: Actor; state: string; submittedAt: string | null }[] };
  commits?: { nodes: { commit: { committedDate: string; statusCheckRollup: { state: string } | null } }[] };
  detail?: PrDetail;
  claimDetail?: IssueDetail;
  /** when detail or claimDetail was read, so a later refresh can reuse it for a while */
  detailAt?: string;
  reviewRequests?: { nodes: { requestedReviewer: { login?: string; name?: string } | null }[] };
  assignees?: { nodes: { login: string }[] };
  labels: { nodes: { name: string; color: string }[] };
};

const FRAGMENTS = /* GraphQL */ `
fragment Repo on Repository { nameWithOwner isPrivate stargazerCount primaryLanguage { name color } }
fragment PRF on PullRequest {
  __typename id number title url state isDraft createdAt updatedAt closedAt mergedAt reviewDecision
  author { __typename login }
  repository { ...Repo }
  comments(last: 3) { totalCount nodes { author { __typename login } createdAt } }
  reviews(last: 3) { nodes { author { __typename login } state submittedAt } }
  commits(last: 1) { nodes { commit { committedDate statusCheckRollup { state } } } }
  reviewRequests(first: 4) { nodes { requestedReviewer { ... on User { login } ... on Team { name } } } }
  assignees(first: 4) { nodes { login } }
  labels(first: 4) { nodes { name color } }
}
fragment ISF on Issue {
  __typename id number title url state createdAt updatedAt closedAt
  author { __typename login }
  repository { ...Repo }
  comments(last: 3) { totalCount nodes { author { __typename login } createdAt } }
  assignees(first: 4) { nodes { login } }
  labels(first: 4) { nodes { name color } }
}`;

// Only the query that searches discussions may carry this: GraphQL rejects a fragment a query doesn't use.
const DISCUSSION_FRAGMENT = /* GraphQL */ `
fragment DSF on Discussion {
  __typename id number title url closed isAnswered createdAt updatedAt closedAt
  author { __typename login }
  repository { ...Repo isArchived }
  comments(last: 3) { totalCount nodes { author { __typename login } createdAt replies(last: 2) { nodes { author { __typename login } createdAt } } } }
  labels(first: 4) { nodes { name color } }
}`;

type RawDiscussion = Omit<RawNode, "__typename" | "state" | "comments" | "repository"> & {
  __typename: "Discussion";
  closed: boolean;
  repository: RawRepo & { isArchived: boolean };
  comments: { totalCount: number; nodes: (RawComment & { replies: { nodes: RawComment[] } })[] };
};

/* A discussion read like an issue: replies count as comments, so "who spoke last" works the same. */
function fromDiscussion(d: RawDiscussion): RawNode {
  const said = d.comments.nodes.flatMap((c) => [{ author: c.author, createdAt: c.createdAt }, ...c.replies.nodes]).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const { nameWithOwner, isPrivate, stargazerCount, primaryLanguage } = d.repository;
  return {
    ...d,
    state: d.closed ? "CLOSED" : "OPEN",
    repository: { nameWithOwner, isPrivate, stargazerCount, primaryLanguage },
    comments: { totalCount: d.comments.totalCount, nodes: said.slice(-3) },
  };
}

export type Source = "mine" | "myIssues" | "review" | "assigned" | "mentions" | "commented" | "incoming" | "recent" | "discussions";

/* How many results each search pulls. Kept modest: one heavy query makes GitHub time out (502).
   20 of your own PRs take about 6 of GitHub's 10 seconds, so anything extra goes in addPrDetail. */
const SIZES: Record<Source, number> = {
  mine: 20,
  myIssues: 30,
  review: 20,
  assigned: 20,
  mentions: 15,
  commented: 15,
  incoming: 20,
  recent: 20,
  discussions: 15,
};

export const SOURCE_WORDS: Record<Source, string> = {
  mine: "your PRs",
  myIssues: "your issues",
  review: "review requests",
  assigned: "assignments",
  mentions: "mentions",
  commented: "threads you commented on",
  incoming: "PRs on your repos",
  recent: "recently closed PRs",
  discussions: "discussions",
};

/* Searches run as five small parallel requests. */
const GROUPS: Source[][] = [
  ["mine"],
  ["recent"],
  ["myIssues", "review", "assigned"],
  ["mentions", "commented"],
  ["incoming", "discussions"],
];

// Only these two are halved. A thread that drops out of another search would come back later as news.
const sizeOf = (src: Source, half: boolean) => (half && (src === "mine" || src === "recent") ? SIZES[src] / 2 : SIZES[src]);

function groupQuery(group: Source[], half: boolean) {
  const vars = group.map((g) => `$${g}: String!`).join(", ");
  const body = group
    .map((g) =>
      g === "discussions"
        ? `${g}: search(query: $${g}, type: DISCUSSION, first: ${sizeOf(g, half)}) { discussionCount nodes { ...DSF } }`
        : `${g}: search(query: $${g}, type: ISSUE, first: ${sizeOf(g, half)}) { issueCount ${g === "mine" ? "pageInfo { hasNextPage endCursor } " : ""}nodes { ...PRF ...ISF } }`,
    )
    .join("\n  ");
  const fragments = group.includes("discussions") ? FRAGMENTS + DISCUSSION_FRAGMENT : FRAGMENTS;
  return `${fragments}\nquery Board(${vars}) {\n  ${body}\n  rateLimit { remaining limit resetAt cost }\n}`;
}

// Your own PRs are read page by page. A page can take about 6 seconds, so they stop at 200.
const MINE_MOST = 200;
const minePage = (half: boolean) => `${FRAGMENTS}\nquery Mine($q: String!, $after: String) {
  mine: search(query: $q, type: ISSUE, first: ${sizeOf("mine", half)}, after: $after) { issueCount pageInfo { hasNextPage endCursor } nodes { ...PRF ...ISF } }
  rateLimit { remaining limit resetAt cost }
}`;

type SearchBlock = {
  issueCount?: number;
  pageInfo?: { hasNextPage: boolean; endCursor: string | null };
  nodes: (RawNode | RawDiscussion | Record<string, never> | null)[];
};
type Rate = { remaining: number; limit: number; resetAt: string; cost: number };

export type RawBoard = {
  login: string;
  fetchedAt: string;
  nodes: (RawNode & { sources: Source[] })[];
  rate: { remaining: number; limit: number; resetAt: string };
  /** searches that failed on this load; the board shows what did arrive */
  missing?: Source[];
  /** searches GitHub has more results for than were read */
  more?: Partial<Record<Source, { shown: number; total: number }>>;
  /** on a first load, what's still on its way, in words */
  pending?: string[];
};

export type BoardOptions = {
  /** called each time part of the board arrives; for a first load, when nothing is on screen yet */
  onPartial?: (b: RawBoard) => void;
  /** the last full board: details of threads that haven't changed since are reused for up to 30 minutes */
  previous?: RawBoard | null;
};

const GROUP_WORDS = ["your PRs", "recently closed PRs", "your issues, reviews and assignments", "mentions and comments", "PRs on your repos and discussions"];
const DETAIL_FRESH = 30 * 60000;

/* `fn` gets true the second time, so a search of your PRs can ask for half as much. */
async function withRetry<T>(fn: (again: boolean) => Promise<T>): Promise<T> {
  try {
    return await fn(false);
  } catch (e) {
    // GitHub answers 502 when a query runs long; one quick retry usually lands.
    if (e instanceof GitHubError && (e.status === 502 || e.status === 504)) {
      await new Promise((r) => setTimeout(r, 600));
      return fn(true);
    }
    throw e;
  }
}

export async function fetchBoard(token: string, login: string, opts: BoardOptions = {}): Promise<RawBoard> {
  const since = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10);
  const L = login;
  const q: Record<Source, string> = {
    // By creation date, so a PR doesn't move between pages while they're read.
    mine: `is:pr is:open author:${L} archived:false sort:created-desc`,
    myIssues: `is:issue is:open author:${L} archived:false sort:updated-desc`,
    review: `is:pr is:open review-requested:${L} archived:false sort:updated-desc`,
    assigned: `is:open assignee:${L} archived:false sort:updated-desc`,
    mentions: `is:open mentions:${L} -author:${L} archived:false sort:updated-desc`,
    commented: `is:open commenter:${L} -author:${L} archived:false sort:updated-desc`,
    incoming: `is:pr is:open user:${L} -author:${L} archived:false sort:updated-desc`,
    recent: `is:pr author:${L} is:closed closed:>${since} sort:updated-desc`,
    // archived:false finds nothing for discussions, so archived repos are dropped below instead.
    discussions: `involves:${L} is:open sort:updated-desc`,
  };
  const byId = new Map<string, RawNode & { sources: Source[] }>();
  let rate: Rate | null = null;
  const missing: Source[] = [];
  const pending = new Set(GROUP_WORDS);
  const counts: NonNullable<RawBoard["more"]> = {};
  const keepRate = (r: Rate | undefined) => {
    if (r && (!rate || r.remaining < rate.remaining)) rate = r;
  };
  const add = (src: Source, block: SearchBlock) => {
    const count = (counts[src] ??= { shown: 0, total: 0 });
    count.shown += block.nodes.length;
    count.total = block.issueCount ?? 0;
    for (const n of block.nodes) {
      if (!n || !("id" in n) || !n.id) continue;
      if (n.__typename === "Discussion" && (n as RawDiscussion).repository.isArchived) continue;
      const node = n.__typename === "Discussion" ? fromDiscussion(n as RawDiscussion) : (n as RawNode);
      const existing = byId.get(node.id);
      if (!existing) byId.set(node.id, { ...node, sources: [src] });
      else if (!existing.sources.includes(src)) existing.sources.push(src);
    }
  };
  const snapshot = (still: string[]): RawBoard => {
    const rl = rate as Rate | null;
    // A failed search is left out, since its threads come from the last board.
    const capped = still.length ? [] : Object.entries(counts).filter(([src, c]) => c.total > c.shown && !missing.includes(src as Source));
    return {
      login,
      fetchedAt: new Date().toISOString(),
      nodes: [...byId.values()],
      rate: rl ? { remaining: rl.remaining, limit: rl.limit, resetAt: rl.resetAt } : { remaining: 0, limit: 0, resetAt: new Date().toISOString() },
      missing: missing.length ? [...missing] : undefined,
      more: capped.length ? Object.fromEntries(capped) : undefined,
      pending: still.length ? still : undefined,
    };
  };

  // Each request lands on its own, so a first load can show your PRs before mentions have arrived.
  const results = await Promise.allSettled(
    GROUPS.map((group, i) =>
      withRetry((again) =>
        gql<Partial<Record<Source, SearchBlock>> & { rateLimit?: Rate }>(
          token,
          groupQuery(group, again),
          Object.fromEntries(group.map((g) => [g, q[g]])),
        ),
      )
        .then(async (data) => {
          keepRate(data.rateLimit);
          for (const src of group) {
            const block = data[src];
            // GitHub can answer 200 with one search null and an error beside it.
            if (!block) missing.push(src);
            else add(src, block);
          }
          let page = group.includes("mine") ? data.mine?.pageInfo : undefined;
          // A first visit shouldn't wait for every page.
          if (page?.hasNextPage && opts.onPartial && byId.size) opts.onPartial(snapshot([...pending, "PR details and claims"]));
          // Once a page had to be halved the rest are asked for that way too.
          let half = (counts.mine?.shown ?? 0) < SIZES.mine;
          while (page?.hasNextPage && counts.mine!.shown < MINE_MOST) {
            const after: string | null = page.endCursor;
            const next = await withRetry((again) => {
              half ||= again;
              return gql<{ mine: SearchBlock | null; rateLimit?: Rate }>(token, minePage(half), { q: q.mine, after });
            }).catch(() => null);
            // The last page can come back empty when a PR was closed meanwhile.
            if (!next?.mine || (!next.mine.nodes.length && next.mine.pageInfo?.hasNextPage)) {
              missing.push("mine");
              break;
            }
            keepRate(next.rateLimit);
            add("mine", next.mine);
            page = next.mine.pageInfo;
          }
        }, (e) => {
          missing.push(...group);
          throw e;
        })
        .finally(() => {
          pending.delete(GROUP_WORDS[i]);
          if (opts.onPartial && byId.size) opts.onPartial(snapshot([...pending, "PR details and claims"]));
        }),
    ),
  );
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed.length === results.length) throw failed[0].reason;

  // A search that failed says nothing about its threads, so keep them as last seen.
  if (missing.length) {
    for (const n of opts.previous?.nodes ?? []) {
      const kept = n.sources.filter((x) => missing.includes(x));
      if (!kept.length) continue;
      const found = byId.get(n.id);
      if (found) found.sources = [...new Set([...found.sources, ...kept])];
      else byId.set(n.id, { ...n, sources: kept });
    }
    if (!byId.size) throw new GitHubError("GitHub only answered part of the request. Try again in a minute.");
  }

  // A thread that hasn't changed keeps the details read for it within the last half hour.
  const before = new Map((opts.previous?.nodes ?? []).map((n) => [n.id, n]));
  const fresh = Date.now() - DETAIL_FRESH;
  for (const n of byId.values()) {
    const old = before.get(n.id);
    if (!old?.detailAt || old.updatedAt !== n.updatedAt || Date.parse(old.detailAt) < fresh) continue;
    if (old.detail) n.detail = old.detail;
    if (old.claimDetail) n.claimDetail = old.claimDetail;
    n.detailAt = old.detailAt;
  }
  await Promise.all([addPrDetail(token, login, byId), addIssueDetail(token, login, byId)]);
  return snapshot([]);
}

// GitHub Actions' app id, so only its suites are read: the ones a maintainer may have to approve.
const ACTIONS_APP_ID = 15368;

type RawDetail = {
  id: string;
  mergeable: PrDetail["mergeable"];
  reviews: { nodes: PrDetail["reviews"] };
  reviewThreads: { nodes: { isResolved: boolean; isOutdated: boolean; comments: { nodes: { author: Actor }[] } }[] };
  commits: { nodes: { commit: { checkSuites: { nodes: ({ conclusion: string | null } | null)[] } | null; statusCheckRollup: { contexts: { nodes: (RawContext | null)[] } } | null } }[] };
};

const DETAIL_QUERY = /* GraphQL */ `query Detail($ids: [ID!]!) { nodes(ids: $ids) { ... on PullRequest { id mergeable
  reviews(last: 3) { nodes { author { __typename login } state submittedAt comments { totalCount } } }
  reviewThreads(last: 20) { nodes { isResolved isOutdated comments(last: 1) { nodes { author { __typename login } } } } }
  commits(last: 1) { nodes { commit {
    checkSuites(first: 5, filterBy: { appId: ${ACTIONS_APP_ID} }) { nodes { conclusion } }
    statusCheckRollup { contexts(first: 40) { nodes { __typename
      ... on CheckRun { name conclusion status detailsUrl }
      ... on StatusContext { context state targetUrl } } } } } } }
} } }`;

/*
 * Branch, review threads, bot reviews and check names for your own open PRs, looked up by id after the searches.
 * Batches of 20 run side by side; a batch that fails leaves its PRs on the plain reasons.
 */
async function addPrDetail(token: string, login: string, byId: Map<string, RawNode>) {
  const ids = [...byId.values()]
    .filter((n) => n.__typename === "PullRequest" && n.state === "OPEN" && !n.detail && n.author?.login?.toLowerCase() === login.toLowerCase())
    .map((n) => n.id);
  const batches = Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20));
  const results = await Promise.allSettled(batches.map((b) => withRetry(() => gql<{ nodes: (RawDetail | null)[] }>(token, DETAIL_QUERY, { ids: b }))));
  for (const r of results) {
    if (r.status === "rejected") continue;
    for (const d of r.value.nodes) {
      const node = d && byId.get(d.id);
      if (!node) continue;
      const commit = d.commits.nodes[0]?.commit;
      node.detailAt = new Date().toISOString();
      node.detail = {
        mergeable: d.mergeable,
        reviews: d.reviews.nodes,
        threads: d.reviewThreads.nodes.map((t) => ({ isResolved: t.isResolved, isOutdated: t.isOutdated, lastAuthor: t.comments.nodes[0]?.author ?? null })),
        ciApproval: (commit?.checkSuites?.nodes ?? []).some((c) => c?.conclusion === "ACTION_REQUIRED"),
        checks: checkNotes(commit?.statusCheckRollup?.contexts.nodes ?? []),
      };
    }
  }
}

type LinkedPr = { number: number; url: string; state: string; author: { login: string } | null; repository: { nameWithOwner: string } } | null;
type RawIssueDetail = {
  id: string;
  comments: { nodes: { author: { login: string } | null; createdAt: string; body: string }[] };
  timelineItems: {
    nodes: (
      | { __typename: "AssignedEvent"; createdAt: string; assignee: { login?: string } | null }
      | { __typename: "CrossReferencedEvent"; createdAt: string; source: LinkedPr }
      | { __typename: "ConnectedEvent"; createdAt: string; subject: LinkedPr }
      | null
    )[];
  };
};

const PR_FIELDS = "... on PullRequest { number url state author { login } repository { nameWithOwner } }";
const ISSUE_DETAIL_QUERY = /* GraphQL */ `query IssueDetail($ids: [ID!]!) { nodes(ids: $ids) { ... on Issue { id
  comments(last: 20) { nodes { author { login } createdAt body } }
  timelineItems(last: 25, itemTypes: [ASSIGNED_EVENT, CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) { nodes { __typename
    ... on AssignedEvent { createdAt assignee { ... on User { login } } }
    ... on CrossReferencedEvent { createdAt source { ${PR_FIELDS} } }
    ... on ConnectedEvent { createdAt subject { ${PR_FIELDS} } }
  } }
} } }`;

/*
 * Claims: for open issues you commented on, were assigned or were mentioned in, find your last ask to take it,
 * when you were assigned, and open or merged PRs in the same repo that point at it. Comment text stays here;
 * only the dates and PRs are kept.
 */
async function addIssueDetail(token: string, login: string, byId: Map<string, RawNode & { sources: Source[] }>) {
  const me = login.toLowerCase();
  const isMe = (l: string | null | undefined) => !!l && l.toLowerCase() === me;
  const ids = [...byId.values()]
    .filter((n) => n.__typename === "Issue" && n.state === "OPEN" && !n.claimDetail && !isMe(n.author?.login))
    .filter((n) => n.sources.some((x) => x === "commented" || x === "assigned" || x === "mentions"))
    .map((n) => n.id)
    .slice(0, 40);
  const batches = Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20));
  const results = await Promise.allSettled(batches.map((b) => withRetry(() => gql<{ nodes: (RawIssueDetail | null)[] }>(token, ISSUE_DETAIL_QUERY, { ids: b }))));
  for (const r of results) {
    if (r.status === "rejected") continue;
    for (const d of r.value.nodes) {
      const node = d && byId.get(d.id);
      if (!node) continue;
      const repo = node.repository.nameWithOwner.toLowerCase();
      const asks = d.comments.nodes.filter((c) => isMe(c.author?.login) && ASKS.test(c.body));
      const assigned = d.timelineItems.nodes.filter((e) => e?.__typename === "AssignedEvent" && isMe(e.assignee?.login));
      const prs = new Map<number, IssueDetail["prs"][number]>();
      for (const e of d.timelineItems.nodes) {
        const pr = e?.__typename === "CrossReferencedEvent" ? e.source : e?.__typename === "ConnectedEvent" ? e.subject : null;
        if (!pr?.number || pr.state === "CLOSED" || pr.repository.nameWithOwner.toLowerCase() !== repo) continue;
        prs.set(pr.number, { number: pr.number, url: pr.url, state: pr.state, author: pr.author?.login ?? null });
      }
      node.detailAt = new Date().toISOString();
      node.claimDetail = { askedAt: asks.at(-1)?.createdAt ?? null, assignedAt: assigned.at(-1)?.createdAt ?? null, prs: [...prs.values()] };
    }
  }
}

/* ---------- history for repo progress ---------- */

export type HistNode = {
  __typename: "PullRequest" | "Issue";
  id: string;
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  createdAt: string;
  closedAt: string | null;
  mergedAt?: string | null;
  repository: RawRepo;
};

export type OwnRepo = {
  nameWithOwner: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  pushedAt: string;
  isFork: boolean;
  primaryLanguage: { name: string; color: string | null } | null;
  issues: { totalCount: number };
  pullRequests: { totalCount: number };
};

const HISTORY_QUERY = /* GraphQL */ `
fragment Repo on Repository { nameWithOwner isPrivate stargazerCount primaryLanguage { name color } }
query History($prs: String!, $issues: String!) {
  viewer {
    repositories(first: 30, ownerAffiliations: OWNER, isFork: false, orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes {
        nameWithOwner description url stargazerCount forkCount pushedAt isFork
        primaryLanguage { name color }
        issues(states: OPEN) { totalCount }
        pullRequests(states: OPEN) { totalCount }
      }
    }
  }
  prs: search(query: $prs, type: ISSUE, first: 100) {
    issueCount
    nodes { ... on PullRequest { __typename id number title url state createdAt closedAt mergedAt repository { ...Repo } } }
  }
  issues: search(query: $issues, type: ISSUE, first: 60) {
    issueCount
    nodes { ... on Issue { __typename id number title url state createdAt closedAt repository { ...Repo } } }
  }
}`;

export type History = { own: OwnRepo[]; prs: HistNode[]; issues: HistNode[]; prCount: number; fetchedAt: string };

export async function fetchHistory(token: string, login: string): Promise<History> {
  const data = await gql<{
    viewer: { repositories: { nodes: OwnRepo[] } };
    prs: { issueCount: number; nodes: HistNode[] };
    issues: { issueCount: number; nodes: HistNode[] };
  }>(token, HISTORY_QUERY, {
    prs: `is:pr author:${login} sort:created-desc`,
    issues: `is:issue author:${login} sort:created-desc`,
  });
  return {
    own: data.viewer.repositories.nodes,
    prs: data.prs.nodes.filter((n) => n && n.id),
    issues: data.issues.nodes.filter((n) => n && n.id),
    prCount: data.prs.issueCount,
    fetchedAt: new Date().toISOString(),
  };
}

/* ---------- discovery for the user's interests ---------- */

export type FoundRepoGql = {
  nameWithOwner: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  createdAt: string;
  primaryLanguage: { name: string; color: string | null } | null;
  repositoryTopics: { nodes: { topic: { name: string } }[] };
};

export type FirstIssue = {
  id: string;
  number: number;
  title: string;
  url: string;
  createdAt: string;
  comments: { totalCount: number };
  repository: { nameWithOwner: string; stargazerCount: number; primaryLanguage: { name: string } | null };
};

/** Young repos for your interests, the ones that match the most of them first. */
export async function fetchDiscovery(token: string, interests: string[], signal?: AbortSignal) {
  const since = new Date(Date.now() - 150 * 86400000).toISOString().slice(0, 10);
  const picked = interests.slice(0, 6);
  const parts: string[] = [];
  const vars: Record<string, string> = {};
  picked.forEach((t, i) => {
    vars[`r${i}`] = `${youngRepos(topicQualifier(t), since)} sort:stars-desc`;
    parts.push(`r${i}: search(query: $r${i}, type: REPOSITORY, first: 12) { nodes { ... on Repository { nameWithOwner description url stargazerCount createdAt primaryLanguage { name color } repositoryTopics(first: 20) { nodes { topic { name } } } } } }`);
  });
  const decl = Object.keys(vars)
    .map((k) => `$${k}: String!`)
    .join(", ");
  const query = `query Discover(${decl}) { ${parts.join("\n")} }`;
  const data = await gql<Record<string, { nodes: FoundRepoGql[] }>>(token, query, vars, false, signal);

  const repos = new Map<string, FoundRepoGql & { matched: string[] }>();
  picked.forEach((t, i) => {
    const found = (data[`r${i}`]?.nodes ?? []).filter(
      (r) => r?.nameWithOwner && !isAdult({ full: r.nameWithOwner, description: r.description ?? "", topics: r.repositoryTopics.nodes.map((n) => n.topic.name) }),
    );
    for (const r of found.slice(0, 8)) {
      const prev = repos.get(r.nameWithOwner);
      if (prev) prev.matched.push(t);
      else repos.set(r.nameWithOwner, { ...r, matched: [t] });
    }
  });
  return [...repos.values()].sort((a, b) => b.matched.length - a.matched.length || b.stargazerCount - a.stargazerCount);
}

/** Good first issues on your own token, by the same rule the server uses for guests. Three languages at most, to stay inside GitHub's limits. */
export async function fetchFirstIssues(token: string, langs: string[], signal?: AbortSignal) {
  const now = Date.now();
  const lists = await Promise.all(langs.slice(0, 3).map((l) => findFirstIssues((query, vars) => gql(token, query, vars, true, signal), l, now)));
  return { issues: pickFirstIssues(lists), fetchedAt: new Date(now).toISOString() };
}

type RestRepo = { full_name: string; description: string | null; stargazers_count: number; language: string | null; created_at: string; html_url: string; topics?: string[] };
const publicTopics = new Map<string, { at: number; repos: FoundRepo[] }>();

/** Young repos for a topic Spool's server won't search, on the visitor's own allowance. Kept an hour: GitHub allows 10 searches a minute. */
export async function fetchTopicPublic(topic: string, signal?: AbortSignal): Promise<FoundRepo[]> {
  const kept = publicTopics.get(topic);
  if (kept && Date.now() - kept.at < 3600000) return kept.repos;
  const since = new Date(Date.now() - 150 * 86400000).toISOString().slice(0, 10);
  const q = youngRepos(topicQualifier(topic), since);
  const res = await guestSearch(`/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=12`, signal);
  if (!res.ok) throw new GitHubError(explain(res.status, `GitHub answered ${res.status}.`), res.status);
  const repos = ((await res.json()) as { items: RestRepo[] }).items
    .map((r) => ({
      full: r.full_name,
      description: r.description ?? "",
      stars: r.stargazers_count,
      language: r.language,
      created: r.created_at,
      url: r.html_url,
      topics: r.topics ?? [],
    }))
    .filter((r) => !isAdult(r))
    .slice(0, 8);
  publicTopics.set(topic, { at: Date.now(), repos });
  return repos;
}

/* ---------- watched issues: one query, one alias per issue ---------- */

export async function fetchWatched(token: string, items: { repo: string; number: number }[]) {
  if (!items.length) return [];
  const vars: Record<string, string | number> = {};
  const parts = items.map((it, i) => {
    const [owner, name] = it.repo.split("/");
    vars[`o${i}`] = owner;
    vars[`n${i}`] = name;
    vars[`i${i}`] = it.number;
    return `w${i}: repository(owner: $o${i}, name: $n${i}) { issue(number: $i${i}) {
      title url state stateReason closedAt
      assignees(first: 3) { nodes { login } }
      comments(last: 30) { totalCount nodes { author { login } authorAssociation body createdAt } }
      closedByPullRequestsReferences(first: 3, includeClosedPrs: true) { nodes { number url state author { login } } }
      timelineItems(last: 15, itemTypes: [CROSS_REFERENCED_EVENT]) { nodes { ... on CrossReferencedEvent { createdAt source { ... on PullRequest { number url state author { login } repository { nameWithOwner } } } } } }
    } }`;
  });
  const decl = items.map((_, i) => `$o${i}: String!, $n${i}: String!, $i${i}: Int!`).join(", ");
  // A deleted or private repo makes GitHub return partial data with errors; read what came back instead of failing the lot.
  let res: Response;
  try {
    res = await fetch(`${API}/graphql`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: `query Watched(${decl}) { ${parts.join("\n")} }`, variables: vars }),
    });
  } catch {
    throw new GitHubError("Couldn't reach api.github.com. Check your connection and try again.");
  }
  noteRate(res, "token");
  if (!res.ok) throw new GitHubError(explain(res.status, `GitHub answered ${res.status}.`), res.status);
  const json = (await res.json()) as { data?: Record<string, { issue: WatchedIssue | null } | null> | null; errors?: { message: string }[] };
  if (!json.data) throw new GitHubError(json.errors?.[0]?.message ?? "GitHub returned no data.");
  return items.map((_, i) => json.data![`w${i}`]?.issue ?? null);
}

/* ---------- watched issues for guests: public REST, two calls per issue ---------- */

type RestUser = { login: string } | null;
type RestIssue = {
  title: string;
  html_url: string;
  state: "open" | "closed";
  state_reason: string | null;
  closed_at: string | null;
  comments: number;
  assignees: { login: string }[] | null;
  pull_request?: unknown;
};
type RestEvent = {
  event: string;
  created_at?: string;
  user?: RestUser;
  author_association?: string;
  body?: string;
  source?: {
    issue?: {
      number: number;
      html_url: string;
      state: string;
      body: string | null;
      user: RestUser;
      pull_request?: { merged_at: string | null };
      repository?: { full_name: string };
    };
  };
};

/** Calls one watched issue costs a guest: the issue, then its timeline (one more page on very long threads). */
export const GUEST_CALLS_PER_ISSUE = 2;

/** The guest allowance as last reported, or null before the first call this hour. */
export function guestLeft(now = Date.now()) {
  return windowLeft(readUsage()["guest:core"], now);
}

/* Refuse up front rather than spend the last calls and leave half a list checked. */
export function guestCanSpend(calls: number) {
  const w = guestLeft();
  if (!w || w.remaining >= calls) return;
  throw new GitHubError(
    `Guest limit reached: GitHub allows ${w.limit} requests an hour without a token, and ${w.remaining} are left. It refills at ${clock(w.resetAt)}. Connect GitHub in Settings for 5,000 an hour.`,
    429,
  );
}

export async function guestGet(path: string, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { headers: { Accept: "application/vnd.github+json" }, signal });
  } catch {
    throw new GitHubError("Couldn't reach api.github.com. Check your connection and try again.");
  }
  noteRate(res, "guest");
  if (res.status === 403 || res.status === 429) {
    const w = guestLeft();
    throw new GitHubError(
      w && w.remaining === 0
        ? `Guest limit reached. It refills at ${clock(w.resetAt)}. Connect GitHub in Settings for 5,000 requests an hour.`
        : "GitHub refused the request. Try again in a few minutes.",
      res.status,
    );
  }
  return res;
}

/* Searches have their own allowance, so guestGet's hourly message would be wrong for them. */
export async function guestSearch(path: string, signal?: AbortSignal): Promise<Response> {
  try {
    return await guestGet(path, signal);
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 403 || e.status === 429)) {
      const limit = readUsage()["guest:search"]?.limit ?? 10;
      throw new GitHubError(`GitHub allows ${limit} searches a minute without a token. Try again in a minute.`, e.status);
    }
    throw e;
  }
}

export const lastPage = (link: string | null) => Number(link?.match(/[?&]page=(\d+)>; rel="last"/)?.[1] ?? 1);
const up = (s: string | null | undefined) => (s ? s.toUpperCase() : null);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* The REST timeline holds the same facts the GraphQL query reads; shape them the same way so watchStatus can't tell. */
function fromRest(repo: string, number: number, issue: RestIssue, events: RestEvent[]): WatchedIssue {
  const closing = new RegExp(
    `\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\b:?\\s+(?:${escapeRe(repo)}#|https://github\\.com/${escapeRe(repo)}/issues/|#)${number}\\b`,
    "i",
  );
  const comments = events.filter((e) => e.event === "commented");
  const prRefs = events
    .filter((e) => e.event === "cross-referenced" && e.source?.issue?.pull_request)
    .map((e) => {
      const i = e.source!.issue!;
      return {
        createdAt: e.created_at ?? "",
        body: i.body ?? "",
        source: {
          number: i.number,
          url: i.html_url,
          state: i.pull_request!.merged_at ? "MERGED" : (up(i.state) ?? "OPEN"),
          author: i.user ? { login: i.user.login } : null,
          repository: { nameWithOwner: i.repository?.full_name ?? "" },
        },
      };
    });
  return {
    title: issue.title,
    url: issue.html_url,
    state: issue.state === "closed" ? "CLOSED" : "OPEN",
    stateReason: up(issue.state_reason),
    closedAt: issue.closed_at,
    assignees: { nodes: (issue.assignees ?? []).map((a) => ({ login: a.login })) },
    comments: {
      totalCount: issue.comments,
      nodes: comments.slice(-30).map((c) => ({
        author: c.user ? { login: c.user.login } : null,
        authorAssociation: c.author_association ?? "NONE",
        body: c.body ?? "",
        createdAt: c.created_at ?? "",
      })),
    },
    // A PR in the same repo that says "fixes #n" is what GitHub would link as closing it.
    closedByPullRequestsReferences: {
      nodes: prRefs
        .filter((r) => r.source.repository.nameWithOwner.toLowerCase() === repo.toLowerCase() && closing.test(r.body))
        .map((r) => ({ number: r.source.number, url: r.source.url, state: r.source.state, author: r.source.author })),
    },
    timelineItems: { nodes: prRefs.slice(-15).map(({ createdAt, source }) => ({ createdAt, source })) },
  };
}

/** One issue, read without a token. Null when it's gone, private, or actually a PR. */
export async function fetchIssuePublic(repo: string, number: number, withTimeline = true): Promise<WatchedIssue | null> {
  const res = await guestGet(`/repos/${repo}/issues/${number}`);
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) throw new GitHubError(explain(res.status, `GitHub answered ${res.status}.`), res.status);
  const issue = (await res.json()) as RestIssue;
  if (issue.pull_request) return null;
  if (!withTimeline) return fromRest(repo, number, issue, []);
  const first = await guestGet(`/repos/${repo}/issues/${number}/timeline?per_page=100`);
  if (!first.ok) throw new GitHubError(explain(first.status, `GitHub answered ${first.status}.`), first.status);
  let events = (await first.json()) as RestEvent[];
  // Long threads: the newest events sit on the last page, and that's where claims and PRs show up.
  const last = lastPage(first.headers.get("link"));
  if (last > 1) {
    const tail = await guestGet(`/repos/${repo}/issues/${number}/timeline?per_page=100&page=${last}`);
    if (tail.ok) events = events.concat((await tail.json()) as RestEvent[]);
  }
  return fromRest(repo, number, issue, events);
}

export async function fetchWatchedPublic(items: { repo: string; number: number }[]) {
  guestCanSpend(items.length * GUEST_CALLS_PER_ISSUE);
  const out: (WatchedIssue | null)[] = [];
  // One at a time, so a limit hit midway stops the run instead of firing every call into a wall.
  for (const it of items) out.push(await fetchIssuePublic(it.repo, it.number));
  return out;
}

/* ---------- following: new issues by each follow's rule, and the free-issue scan ---------- */

const FOLLOW_FIELDS = /* GraphQL */ `fragment FI on Issue { id number title url createdAt authorAssociation author { login }
  repository { nameWithOwner }
  labels(first: 6) { nodes { name } }
  comments(last: 8) { totalCount nodes { author { login } authorAssociation body createdAt } }
  timelineItems(last: 10, itemTypes: [CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) { nodes {
    ... on CrossReferencedEvent { source { ... on PullRequest { number url state repository { nameWithOwner } } } }
    ... on ConnectedEvent { subject { ... on PullRequest { number url state repository { nameWithOwner } } } } } }
}`;

/** GitHub's own spelling of a follow target, or why it can't be followed. Search would quietly find nothing for a typo. */
export async function resolveFollowTarget(token: string, kind: Follow["kind"], target: string): Promise<{ target: string } | { error: string }> {
  if (kind === "repo") {
    const [owner, name] = target.split("/");
    const d = await gql<{ repository: { nameWithOwner: string; isArchived: boolean } | null }>(
      token,
      `query R($o: String!, $n: String!) { repository(owner: $o, name: $n) { nameWithOwner isArchived } }`,
      { o: owner, n: name },
    ).catch((e) => (e instanceof GitHubError && /resolve|could not/i.test(e.message) ? { repository: null } : Promise.reject(e)));
    if (!d.repository) return { error: `GitHub has no repo called ${target} that this token can see.` };
    if (d.repository.isArchived) return { error: `${d.repository.nameWithOwner} is archived, so it won't get new issues.` };
    return { target: d.repository.nameWithOwner };
  }
  const d = await gql<{ repositoryOwner: { __typename: string; login: string } | null }>(token, `query O($l: String!) { repositoryOwner(login: $l) { __typename login } }`, { l: target });
  if (!d.repositoryOwner) return { error: `GitHub has no account called ${target}.` };
  if (kind === "maintainer" && d.repositoryOwner.__typename === "Organization") return { error: `${d.repositoryOwner.login} is an org. Follow it without the @.` };
  return { target: d.repositoryOwner.login };
}

/*
 * One aliased search per follow, eight to a request, side by side. `scan` runs the free-issue scan instead
 * (repos and orgs only). Follows whose request failed come back in `failed`, so the page can say so.
 */
export async function fetchFollowing(token: string, me: string, follows: Follow[], scan = false) {
  const list = scan ? follows.filter((f) => f.kind !== "maintainer") : follows;
  const chunks = Array.from({ length: Math.ceil(list.length / 8) }, (_, i) => list.slice(i * 8, i * 8 + 8));
  const results: Record<string, FollowIssue[]> = {};
  const failed: string[] = [];
  const settled = await Promise.allSettled(
    chunks.map((chunk) => {
      const vars = Object.fromEntries(chunk.map((f, i) => [`q${i}`, scan ? freeScanQuery(f) : newIssuesQuery(f)]));
      const decl = chunk.map((_, i) => `$q${i}: String!`).join(", ");
      const body = chunk.map((_, i) => `f${i}: search(query: $q${i}, type: ISSUE, first: ${scan ? 30 : 15}) { nodes { ...FI } }`).join("\n");
      return withRetry(() => gql<Record<string, { nodes: (RawFollowIssue | Record<string, never>)[] }>>(token, `${FOLLOW_FIELDS}\nquery Follow(${decl}) {\n${body}\n}`, vars));
    }),
  );
  const now = Date.now();
  settled.forEach((r, ci) => {
    chunks[ci].forEach((f, i) => {
      if (r.status === "rejected") return void failed.push(f.id);
      results[f.id] = (r.value[`f${i}`]?.nodes ?? []).filter((n): n is RawFollowIssue => !!n && "id" in n && !!n.id).map((n) => toFollowIssue(n, me, now));
    });
  });
  return { results, failed, at: new Date().toISOString() };
}

/* ---------- can an outsider land work here? one request per repo ---------- */

const FILE = (alias: string, path: string) => `${alias}: object(expression: "HEAD:${path}") { ... on Blob { text } }`;
const REPO_CHECK_QUERY = /* GraphQL */ `query Check($o: String!, $n: String!, $merged: String!, $closed: String!, $gfi: String!) {
  repository(owner: $o, name: $n) {
    nameWithOwner url pushedAt isArchived
    licenseInfo { spdxId name }
    codeOfConduct { name }
    ${FILE("c1", "CONTRIBUTING.md")} ${FILE("c2", ".github/CONTRIBUTING.md")} ${FILE("c3", "docs/CONTRIBUTING.md")}
    ${FILE("ai1", "AI_POLICY.md")} ${FILE("ai2", ".github/AI_POLICY.md")}
    workflows: object(expression: "HEAD:.github/workflows") { ... on Tree { entries { name } } }
  }
  merged: search(query: $merged, type: ISSUE, first: 100) { issueCount nodes { ... on PullRequest { title authorAssociation author { __typename login } } } }
  closed: search(query: $closed, type: ISSUE, first: 40) { nodes { ... on PullRequest { createdAt mergedAt authorAssociation author { __typename login }
    comments(first: 5) { nodes { createdAt author { __typename login } } }
    reviews(first: 5) { nodes { submittedAt author { __typename login } } }
    commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 30) { nodes { ... on CheckRun { name } ... on StatusContext { context } } } } } } } } } }
  gfi: search(query: $gfi, type: ISSUE, first: 1) { issueCount }
}`;

export async function fetchRepoCheck(token: string, repo: string): Promise<RepoCheck | null> {
  const [o, n] = repo.split("/");
  const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const raw = await gql<RawRepoCheck>(token, REPO_CHECK_QUERY, {
    o,
    n,
    merged: `repo:${repo} is:pr is:merged merged:>${since}`,
    closed: `repo:${repo} is:pr is:closed sort:updated-desc`,
    gfi: `repo:${repo} is:issue is:open no:assignee label:"good first issue"`,
  });
  return summarize(raw, new Date().toISOString());
}

/* ---------- logbook: your PRs, newest first, 100 a page, five pages at most ---------- */

export async function fetchLogPrs(token: string, login: string): Promise<{ prs: LogPr[]; total: number }> {
  const prs: LogPr[] = [];
  let after: string | null = null;
  let total = 0;
  for (let page = 0; page < 5; page++) {
    const d: {
      s: {
        issueCount: number;
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: ({ number: number; title: string; url: string; createdAt: string; mergedAt: string | null; repository: { nameWithOwner: string } } | Record<string, never>)[];
      };
    } = await gql(
      token,
      `query Log($q: String!, $after: String) { s: search(query: $q, type: ISSUE, first: 100, after: $after) { issueCount pageInfo { hasNextPage endCursor }
        nodes { ... on PullRequest { number title url createdAt mergedAt repository { nameWithOwner } } } } }`,
      { q: `is:pr author:${login} sort:created-desc`, after },
    );
    total = d.s.issueCount;
    for (const n of d.s.nodes) if (n && "number" in n) prs.push({ repo: n.repository.nameWithOwner, number: n.number, title: n.title, url: n.url, createdAt: n.createdAt, mergedAt: n.mergedAt });
    if (!d.s.pageInfo.hasNextPage) break;
    after = d.s.pageInfo.endCursor;
  }
  return { prs, total };
}

/* ---------- October PRs ---------- */

export async function fetchOctober(token: string, login: string, year: number) {
  const q = `is:pr author:${login} created:${year}-10-01..${year}-10-31`;
  const data = await gql<{
    s: { issueCount: number; nodes: { id: string; number: number; title: string; url: string; state: string; repository: { nameWithOwner: string; repositoryTopics: { nodes: { topic: { name: string } }[] } }; labels: { nodes: { name: string }[] } }[] };
  }>(
    token,
    `query Oct($q: String!) { s: search(query: $q, type: ISSUE, first: 50) { issueCount nodes { ... on PullRequest { id number title url state repository { nameWithOwner repositoryTopics(first: 20) { nodes { topic { name } } } } labels(first: 10) { nodes { name } } } } } }`,
    { q },
  );
  return data.s;
}

export type OctoberPr = { id: string; title: string; url: string; repo: string; state: string };

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

/** A GitHub username from a name, @name or profile link. */
export function parseLogin(input: string): { login: string } | { error: string } {
  const v = input
    .trim()
    .replace(/^@/, "")
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "")
    .replace(/\/+$/, "");
  if (!v) return { error: "Type a GitHub username." };
  if (!LOGIN.test(v)) return { error: "That isn't a GitHub username. They use letters, numbers and single hyphens." };
  return { login: v };
}

type RestSearchPr = { node_id: string; title: string; html_url: string; state: "open" | "closed"; repository_url: string; pull_request?: { merged_at: string | null } };

/** The same count for guests: public PRs only, read with one search. */
export async function fetchOctoberPublic(login: string, year: number) {
  const q = `is:pr author:${login} created:${year}-10-01..${year}-10-31`;
  const res = await guestSearch(`/search/issues?q=${encodeURIComponent(q)}&per_page=50`);
  if (res.status === 422) throw new GitHubError(`GitHub has no user called ${login}.`, 422);
  if (!res.ok) throw new GitHubError(explain(res.status, `GitHub answered ${res.status}.`), res.status);
  const json = (await res.json()) as { total_count: number; items: RestSearchPr[] };
  const items: OctoberPr[] = json.items.map((i) => ({
    id: i.node_id,
    title: i.title,
    url: i.html_url,
    repo: i.repository_url.replace(`${API}/repos/`, ""),
    state: i.pull_request?.merged_at ? "MERGED" : i.state.toUpperCase(),
  }));
  return { total: json.total_count, items };
}

/* ---------- timeline for one thread (detail panel) ---------- */

export type TimelineEvent = { at: string; actor: string | null; text: string; kind: string };

export async function fetchTimeline(token: string, id: string): Promise<TimelineEvent[]> {
  type Said = { createdAt: string; author: { login: string } | null; bodyText: string };
  const data = await gql<{
    node: {
      timelineItems?: {
        nodes: ({ __typename: string } & Record<string, unknown>)[];
      };
      comments?: { nodes: (Said & { replies: { nodes: Said[] } })[] };
    } | null;
  }>(
    token,
    `query T($id: ID!) { node(id: $id) {
      ... on PullRequest { timelineItems(last: 30, itemTypes: [ISSUE_COMMENT, PULL_REQUEST_REVIEW, PULL_REQUEST_COMMIT, REVIEW_REQUESTED_EVENT, LABELED_EVENT, MERGED_EVENT, CLOSED_EVENT, REOPENED_EVENT, READY_FOR_REVIEW_EVENT, ASSIGNED_EVENT]) { nodes { __typename
        ... on IssueComment { createdAt author { login } bodyText }
        ... on PullRequestReview { createdAt author { login } state bodyText }
        ... on PullRequestCommit { commit { committedDate messageHeadline author { user { login } } } }
        ... on ReviewRequestedEvent { createdAt actor { login } requestedReviewer { ... on User { login } } }
        ... on LabeledEvent { createdAt actor { login } label { name } }
        ... on MergedEvent { createdAt actor { login } }
        ... on ClosedEvent { createdAt actor { login } }
        ... on ReopenedEvent { createdAt actor { login } }
        ... on ReadyForReviewEvent { createdAt actor { login } }
        ... on AssignedEvent { createdAt actor { login } }
      } } }
      ... on Issue { timelineItems(last: 30, itemTypes: [ISSUE_COMMENT, LABELED_EVENT, CLOSED_EVENT, REOPENED_EVENT, ASSIGNED_EVENT, CROSS_REFERENCED_EVENT]) { nodes { __typename
        ... on IssueComment { createdAt author { login } bodyText }
        ... on LabeledEvent { createdAt actor { login } label { name } }
        ... on ClosedEvent { createdAt actor { login } }
        ... on ReopenedEvent { createdAt actor { login } }
        ... on AssignedEvent { createdAt actor { login } assignee { ... on User { login } } }
        ... on CrossReferencedEvent { createdAt actor { login } source { ... on PullRequest { number repository { nameWithOwner } } } }
      } } }
      ... on Discussion { comments(last: 15) { nodes { createdAt author { login } bodyText
        replies(last: 5) { nodes { createdAt author { login } bodyText } } } } }
    } }`,
    { id },
  );
  const items = data.node?.timelineItems?.nodes ?? [];
  const out: TimelineEvent[] = [];
  const login = (o: unknown) => (o as { login?: string } | null)?.login ?? null;
  const clip = (s: unknown) => {
    const t = String(s ?? "").replace(/\s+/g, " ").trim();
    return t.length > 140 ? `${t.slice(0, 139)}…` : t;
  };
  for (const it of items) {
    const t = it?.__typename;
    if (t === "IssueComment") out.push({ at: it.createdAt as string, actor: login(it.author), text: clip(it.bodyText) || "commented", kind: "comment" });
    else if (t === "PullRequestReview") {
      const st = String(it.state);
      const verb = st === "APPROVED" ? "approved" : st === "CHANGES_REQUESTED" ? "requested changes" : "reviewed";
      out.push({ at: it.createdAt as string, actor: login(it.author), text: clip(it.bodyText) ? `${verb}: ${clip(it.bodyText)}` : verb, kind: "review" });
    } else if (t === "PullRequestCommit") {
      const c = it.commit as { committedDate: string; messageHeadline: string; author: { user: { login: string } | null } };
      out.push({ at: c.committedDate, actor: c.author?.user?.login ?? null, text: `pushed: ${c.messageHeadline}`, kind: "commit" });
    } else if (t === "ReviewRequestedEvent") out.push({ at: it.createdAt as string, actor: login(it.actor), text: `requested a review from ${login(it.requestedReviewer) ?? "a team"}`, kind: "event" });
    else if (t === "LabeledEvent") out.push({ at: it.createdAt as string, actor: login(it.actor), text: `labelled ${(it.label as { name: string }).name}`, kind: "event" });
    else if (t === "MergedEvent") out.push({ at: it.createdAt as string, actor: login(it.actor), text: "merged it", kind: "merged" });
    else if (t === "ClosedEvent") out.push({ at: it.createdAt as string, actor: login(it.actor), text: "closed it", kind: "closed" });
    else if (t === "ReopenedEvent") out.push({ at: it.createdAt as string, actor: login(it.actor), text: "reopened it", kind: "event" });
    else if (t === "ReadyForReviewEvent") out.push({ at: it.createdAt as string, actor: login(it.actor), text: "marked it ready for review", kind: "event" });
    else if (t === "AssignedEvent") out.push({ at: it.createdAt as string, actor: login(it.actor), text: `assigned ${login(it.assignee) ?? "someone"}`, kind: "event" });
    else if (t === "CrossReferencedEvent") {
      const src = it.source as { number?: number; repository?: { nameWithOwner: string } } | null;
      if (src?.number) out.push({ at: it.createdAt as string, actor: login(it.actor), text: `referenced it from ${src.repository?.nameWithOwner}#${src.number}`, kind: "event" });
    }
  }
  // Discussions have no timeline, only comments and their replies.
  for (const c of data.node?.comments?.nodes ?? []) {
    out.push({ at: c.createdAt, actor: login(c.author), text: clip(c.bodyText) || "commented", kind: "comment" });
    for (const r of c.replies.nodes) out.push({ at: r.createdAt, actor: login(r.author), text: `replied: ${clip(r.bodyText)}`, kind: "comment" });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
