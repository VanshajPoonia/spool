import type { FirstIssue } from "./github";
import { MAINTAINER } from "./watch";

/*
 * Good first issues, the same way for guests and tokens. It starts from active repos with 30+ stars,
 * because searching issues directly returns thousands from repos nobody uses.
 */

const DAY = 86400000;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

export const firstIssueRepos = (lang: string, now: number) => `language:${lang} good-first-issues:>0 stars:30..50000 archived:false pushed:>${day(now - 7 * DAY)}`;

/** Issue searches over those repos, each with seven repos at most and under 256 characters. */
export function firstIssueQueries(repos: string[], comments: string, now: number): string[] {
  const base = `is:issue is:open label:"good first issue" no:assignee -linked:pr comments:${comments} created:>${day(now - 90 * DAY)}`;
  const groups: string[][] = [];
  for (const part of repos.map((r) => `repo:${r}`)) {
    const last = groups.at(-1);
    if (last && last.length < 7 && [base, ...last, part].join(" ").length < 256) last.push(part);
    else groups.push([part]);
  }
  return groups.map((g) => [base, ...g].join(" "));
}

const PR = "... on PullRequest { number state repository { nameWithOwner } }";
const REFS = 6;
const ISSUE = `... on Issue { id number title url createdAt repository { nameWithOwner stargazerCount primaryLanguage { name } }
  assignees(first: 1) { totalCount }
  comments(first: 6) { totalCount nodes { author { __typename login } authorAssociation } }
  timelineItems(last: ${REFS}, itemTypes: [CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) { nodes {
    ... on CrossReferencedEvent { source { ${PR} } }
    ... on ConnectedEvent { subject { ${PR} } } } } }`;

type RawPr = { number?: number; state?: string; repository?: { nameWithOwner: string } } | null;
export type RawFirstIssue = Omit<FirstIssue, "comments"> & {
  assignees: { totalCount: number };
  comments: { totalCount: number; nodes: { author: { __typename: string; login: string } | null; authorAssociation: string }[] };
  timelineItems: { nodes: ({ source?: RawPr; subject?: RawPr } | null)[] };
};

// Stricter than the board's rule, which takes any name ending in "bot": someone called talbot can ask for an issue too.
const isBot = (a: { __typename: string; login: string }) => a.__typename === "Bot" || /(\[bot\]|-bot)$/i.test(a.login);

/*
 * No assignee, no open or merged PR, and nobody from outside the project in the comments. Any outside comment
 * counts, since "i want to work on this issue" comes in every wording and every language.
 */
function isUntouched(i: RawFirstIssue) {
  if (i.assignees.totalCount || i.comments.totalCount > i.comments.nodes.length) return false;
  // A deleted account has no author, and could have asked.
  if (i.comments.nodes.some((c) => !c.author || (!isBot(c.author) && !MAINTAINER.has(c.authorAssociation)))) return false;
  // Six references is all Spool reads, so an older PR could be missing.
  if (i.timelineItems.nodes.length >= REFS) return false;
  return !i.timelineItems.nodes.some((e) => {
    const pr = e?.source ?? e?.subject;
    return pr?.number && pr.state !== "CLOSED" && pr.repository?.nameWithOwner.toLowerCase() === i.repository.nameWithOwner.toLowerCase();
  });
}

/** What the list needs from the issues that pass. Who commented stays here. */
export function untouched(nodes: (RawFirstIssue | null)[], now: number): FirstIssue[] {
  return nodes
    .filter((i) => !!i?.id && now - Date.parse(i.createdAt) < 90 * DAY && isUntouched(i))
    .map((i) => {
      const { id, number, title, url, createdAt, comments, repository } = i!;
      return { id, number, title, url, createdAt, comments: { totalCount: comments.totalCount }, repository };
    });
}

/** Runs one GraphQL query and throws when any part of the answer is missing. */
type Ask = <T>(query: string, variables: Record<string, string>) => Promise<T>;

/** One language's untouched issues: active repos first, then their issues, five searches to a request, side by side. */
export async function findFirstIssues(ask: Ask, lang: string, now: number): Promise<FirstIssue[]> {
  const { names } = await ask<{ names: { nodes: ({ nameWithOwner?: string } | null)[] } }>(
    "query($q: String!) { names: search(query: $q, type: REPOSITORY, first: 100) { nodes { ... on Repository { nameWithOwner } } } }",
    { q: `${firstIssueRepos(lang, now)} sort:updated-desc` },
  );
  const queries = firstIssueQueries(names.nodes.flatMap((r) => r?.nameWithOwner ?? []), "<=6", now);
  const requests: Record<string, string>[] = [];
  queries.forEach((q, i) => {
    if (i % 5 === 0) requests.push({});
    requests.at(-1)![`q${i % 5}`] = q;
  });
  const answers = await Promise.all(
    requests.map((vars) => {
      const keys = Object.keys(vars);
      const searches = keys.map((k) => `${k}: search(query: $${k}, type: ISSUE, first: 10) { nodes { ${ISSUE} } }`);
      return ask<Record<string, { nodes: (RawFirstIssue | null)[] }>>(`query(${keys.map((k) => `$${k}: String!`).join(", ")}) { ${searches.join("\n")} }`, vars);
    }),
  );
  return untouched(answers.flatMap((a) => Object.values(a).flatMap((s) => s.nodes)), now);
}

/*
 * One list from several searches, shaped the same for guests and tokens:
 * no repeats, repos with 30+ stars first, and two issues per repo at most.
 */
export function pickFirstIssues(lists: FirstIssue[][]): FirstIssue[] {
  const seen = new Set<string>();
  const issues: FirstIssue[] = [];
  for (const list of lists) {
    for (const i of list) {
      if (!i?.id || seen.has(i.id) || i.repository.stargazerCount < 30) continue;
      seen.add(i.id);
      issues.push(i);
    }
  }
  issues.sort((a, b) => b.repository.stargazerCount - a.repository.stargazerCount);
  // A busy repo can label a dozen issues in a day; two each keeps the list worth scanning.
  const perRepo = new Map<string, number>();
  return issues
    .filter((i) => {
      const n = (perRepo.get(i.repository.nameWithOwner) ?? 0) + 1;
      perRepo.set(i.repository.nameWithOwner, n);
      return n <= 2;
    })
    .slice(0, 24);
}
