import assert from "node:assert/strict";
import { test } from "node:test";
import { findFirstIssues, untouched, type RawFirstIssue } from "../src/lib/first-issues";
import { fetchFirstIssues } from "../src/lib/github";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86400000).toISOString();

type Comment = RawFirstIssue["comments"]["nodes"][number];
const says = (login: string, authorAssociation = "NONE", __typename = "User"): Comment => ({ author: { __typename, login }, authorAssociation });
const pr = (state: string, nameWithOwner = "a/b") => ({ source: { number: 7, state, repository: { nameWithOwner } } });

const issue = (over: Partial<RawFirstIssue> = {}): RawFirstIssue => ({
  id: "i1",
  number: 1,
  title: "Fix a typo",
  url: "u",
  createdAt: daysAgo(10),
  repository: { nameWithOwner: "a/b", stargazerCount: 90, primaryLanguage: { name: "Python" } },
  assignees: { totalCount: 0 },
  comments: { totalCount: 0, nodes: [] },
  timelineItems: { nodes: [] },
  ...over,
});
const comments = (...nodes: Comment[]) => ({ comments: { totalCount: nodes.length, nodes } });
const listed = (over: Partial<RawFirstIssue>) => untouched([issue(over)], NOW).length === 1;

test("any sign that someone started leaves the issue out", () => {
  const out: Record<string, Partial<RawFirstIssue>> = {
    "an outside comment": comments(says("ana")),
    "a past contributor's comment": comments(says("ana", "CONTRIBUTOR")),
    "a person called talbot": comments(says("talbot")),
    "a deleted commenter": comments({ author: null, authorAssociation: "NONE" }),
    "a comment Spool didn't read": { comments: { totalCount: 2, nodes: [says("lead", "OWNER")] } },
    "an assignee": { assignees: { totalCount: 1 } },
    "an open PR": { timelineItems: { nodes: [pr("OPEN")] } },
    "a merged PR": { timelineItems: { nodes: [pr("MERGED", "A/B")] } },
    "a connected PR": { timelineItems: { nodes: [{ subject: pr("OPEN").source }] } },
    "more references than Spool reads": { timelineItems: { nodes: Array(6).fill(pr("CLOSED")) } },
    "91 days old": { createdAt: daysAgo(91) },
  };
  assert.deepEqual(Object.keys(out).filter((k) => listed(out[k])), []);
});

test("the project's own words, bots and dead or foreign PRs don't count", () => {
  const stay: Record<string, Partial<RawFirstIssue>> = {
    "nothing at all": {},
    "a maintainer's comment": comments(says("lead", "MEMBER")),
    "a bot's comment": comments(says("stale", "NONE", "Bot"), says("renovate[bot]"), says("moss-bot")),
    "a closed PR": { timelineItems: { nodes: [pr("CLOSED")] } },
    "a PR in another repo": { timelineItems: { nodes: [pr("OPEN", "fork/b")] } },
    "an empty event": { timelineItems: { nodes: [null, {}] } },
  };
  assert.deepEqual(Object.keys(stay).filter((k) => !listed(stay[k])), []);
});

test("who commented never leaves the check", () => {
  const [one] = untouched([issue(comments(says("lead", "OWNER")))], NOW);
  assert.equal(JSON.stringify(one).includes("lead"), false);
  assert.deepEqual(one.comments, { totalCount: 1 });
});

test("repos first, then their issues in short searches, five to a request", async () => {
  const names = Array.from({ length: 40 }, (_, i) => `some-owner-${i}/some-repo-${i}`);
  const asked: Record<string, string>[] = [];
  const sent: string[] = [];
  const list = await findFirstIssues(
    async <T>(query: string, vars: Record<string, string>) => {
      asked.push(vars);
      sent.push(query);
      if (asked.length === 1) return { names: { nodes: names.map((nameWithOwner) => ({ nameWithOwner })) } } as T;
      return Object.fromEntries(Object.keys(vars).map((k) => [k, { nodes: [issue({ id: vars[k] }), {}] }])) as T;
    },
    "python",
    NOW,
  );
  assert.match(Object.values(asked[0])[0], /^language:python good-first-issues:>0 stars:30\.\.50000 archived:false pushed:>2026-12-15 sort:updated-desc$/);
  const searches = asked.slice(1).flatMap((v) => Object.values(v));
  assert.ok(searches.every((q) => q.length < 256 && q.split("repo:").length - 1 <= 7 && q.startsWith('is:issue is:open label:"good first issue" no:assignee -linked:pr comments:<=6 created:>2026-09-23 repo:')));
  // What the rule reads has to be asked for, or a missing field would look like a quiet issue.
  for (const part of ["assignees(first: 1) { totalCount }", "comments(first: 6) { totalCount", "__typename login", "authorAssociation", "[CROSS_REFERENCED_EVENT, CONNECTED_EVENT]", "CrossReferencedEvent { source", "ConnectedEvent { subject", "state repository"])
    assert.ok(sent.slice(1).every((q) => q.includes(part)), part);
  assert.deepEqual(searches.flatMap((q) => [...q.matchAll(/repo:(\S+)/g)].map((m) => m[1])), names);
  assert.ok(asked.slice(1).every((v) => Object.keys(v).length <= 5));
  assert.equal(list.length, searches.length);
});

test("no active repos means no second search", async () => {
  let calls = 0;
  const none = await findFirstIssues(async <T>() => (calls++, { names: { nodes: [] } }) as T, "zig", NOW);
  assert.deepEqual([none, calls], [[], 1]);
});

test("half an answer from GitHub is a failure, not a short list", async () => {
  globalThis.fetch = async (_url, init) => {
    const names = String(init?.body).includes("good-first-issues");
    return Response.json(names ? { data: { names: { nodes: [{ nameWithOwner: "a/b" }] } } } : { data: { q0: null }, errors: [{ message: "Resource limits for this query exceeded" }] });
  };
  await assert.rejects(fetchFirstIssues("t", ["python"]), /Resource limits/);
});

test("three languages at most on a visitor's own token", async () => {
  const langs: string[] = [];
  globalThis.fetch = async (_url, init) => {
    langs.push((JSON.parse(String(init?.body)) as { variables: { q: string } }).variables.q.split(" ")[0]);
    return Response.json({ data: { names: { nodes: [] } } });
  };
  await fetchFirstIssues("t", ["python", "go", "rust", "zig"]);
  assert.deepEqual(langs, ["language:python", "language:go", "language:rust"]);
});
