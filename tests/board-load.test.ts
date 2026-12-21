import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchBoard, fetchTopicPublic, type RawNode, type Source } from "../src/lib/github";

const ME = "octo";

const thread = (num: number, kind: "PullRequest" | "Issue" = "PullRequest"): RawNode => ({
  __typename: kind,
  id: `${kind}-${num}`,
  number: num,
  title: `Thread ${num}`,
  url: `https://github.com/acme/widget/issues/${num}`,
  state: "OPEN",
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-02T00:00:00Z",
  closedAt: null,
  author: { login: ME },
  repository: { nameWithOwner: "acme/widget", isPrivate: false, stargazerCount: 1, primaryLanguage: null },
  comments: { totalCount: 0, nodes: [] },
  labels: { nodes: [] },
});

type Vars = Partial<Record<Source, string>> & { ids?: string[]; after?: string };
type Answer = { status?: number; data?: Record<string, unknown> };
const rateLimit = { remaining: 4999, limit: 5000, resetAt: "2026-11-16T13:00:00Z", cost: 1 };

/* A fake GitHub: `answer` sees each search request; detail lookups find nothing. */
function fakeGitHub(answer: (v: Vars) => Answer) {
  globalThis.fetch = async (_url, init) => {
    const { variables } = JSON.parse(String(init?.body)) as { variables: Vars };
    const a = variables.ids ? { data: { nodes: [] } } : answer(variables);
    return new Response(JSON.stringify({ data: a.data }), { status: a.status ?? 200 });
  };
}

/* Each search asked for answers with its own nodes, or nothing. */
const searches = (v: Vars, found: Partial<Record<Source, (RawNode | null)[]>>) => ({
  data: { ...Object.fromEntries((Object.keys(v) as Source[]).map((k) => [k, { nodes: found[k] ?? [] }])), rateLimit },
});

const FOUND = { mine: [thread(1), thread(2)], myIssues: [thread(3, "Issue")] };
const ids = (b: { nodes: { id: string }[] }) => b.nodes.map((n) => n.id).sort();
const ALL = ["Issue-3", "PullRequest-1", "PullRequest-2"];

async function goodLoad() {
  fakeGitHub((v) => searches(v, FOUND));
  const board = await fetchBoard("t", ME);
  assert.deepEqual(ids(board), ALL);
  return board;
}

test("a request that fails keeps its threads as last seen", async () => {
  const previous = await goodLoad();
  fakeGitHub((v) => (v.myIssues ? { status: 500 } : searches(v, FOUND)));
  const board = await fetchBoard("t", ME, { previous });
  assert.deepEqual(ids(board), ALL);
  assert.ok(board.missing?.includes("myIssues"));
});

test("a search GitHub returns as null is missing, not empty", async () => {
  const previous = await goodLoad();
  fakeGitHub((v) => {
    const a = searches(v, FOUND);
    return v.mine ? { data: { ...a.data, mine: null } } : a;
  });
  const board = await fetchBoard("t", ME, { previous });
  assert.deepEqual(ids(board), ALL);
  assert.deepEqual(board.missing, ["mine"]);
});

test("a thread keeps the search that failed among its sources", async () => {
  const both = { review: [thread(4)], commented: [thread(4)] };
  fakeGitHub((v) => searches(v, both));
  const previous = await fetchBoard("t", ME);
  assert.deepEqual(previous.nodes[0].sources.toSorted(), ["commented", "review"]);
  fakeGitHub((v) => {
    const a = searches(v, both);
    return v.review ? { data: { ...a.data, review: null } } : a;
  });
  const board = await fetchBoard("t", ME, { previous });
  assert.deepEqual(board.nodes[0].sources.toSorted(), ["commented", "review"]);
  fakeGitHub((v) => {
    const a = searches(v, {});
    return v.review ? { data: { ...a.data, review: null } } : a;
  });
  assert.deepEqual((await fetchBoard("t", ME, { previous: board })).nodes[0].sources, ["review"]);
});

test("a null result among the others drops only itself", async () => {
  fakeGitHub((v) => searches(v, { ...FOUND, mine: [thread(1), null, thread(2)] }));
  const board = await fetchBoard("t", ME);
  assert.deepEqual(ids(board), ALL);
});

/* GitHub with `total` open PRs of yours, read 40 to a page. */
function manyPrs(total: number, { laterPagesFail = false } = {}) {
  const all = Array.from({ length: total }, (_, i) => thread(i + 1));
  const page = (from: number) => ({ issueCount: total, pageInfo: { hasNextPage: from + 40 < total, endCursor: String(from + 40) }, nodes: all.slice(from, from + 40) });
  fakeGitHub((v) => {
    if (v.after) return laterPagesFail ? { status: 500 } : { data: { mine: page(Number(v.after)), rateLimit } };
    const a = searches(v, {});
    return v.mine ? { data: { ...a.data, mine: page(0) } } : a;
  });
  return all;
}

test("reads every page of your open PRs", async () => {
  manyPrs(60);
  const board = await fetchBoard("t", ME);
  assert.equal(board.nodes.length, 60);
  assert.equal(board.missing, undefined);
  assert.equal(board.more, undefined);
});

test("a later page that fails keeps the rest of your PRs as last seen", async () => {
  const all = manyPrs(60, { laterPagesFail: true });
  const nodes = all.map((n) => ({ ...n, sources: ["mine" as const] }));
  const previous = { login: ME, fetchedAt: "2026-11-16T12:00:00Z", rate: rateLimit, nodes };
  const board = await fetchBoard("t", ME, { previous });
  assert.equal(board.nodes.length, 60);
  assert.deepEqual(board.missing, ["mine"]);
  assert.equal(board.more, undefined);
});

test("stops at five pages and says how many there are", async () => {
  manyPrs(230);
  const board = await fetchBoard("t", ME);
  assert.equal(board.nodes.length, 200);
  assert.deepEqual(board.more, { mine: { shown: 200, total: 230 } });
});

test("details this token can't read don't stop the board", async () => {
  const pr = { id: "PullRequest-1", mergeable: "UNKNOWN", reviews: { nodes: [] }, reviewThreads: { nodes: [] }, commits: { nodes: [{ commit: { checkSuites: null, statusCheckRollup: { contexts: { nodes: [null] } } } }] } };
  const issue = { id: "Issue-3", comments: { nodes: [] }, timelineItems: { nodes: [null] } };
  globalThis.fetch = async (_url, init) => {
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Vars };
    const found = { mine: [thread(1)], commented: [{ ...thread(3, "Issue"), author: { login: "someone" } }] };
    const data = variables.ids ? { nodes: [query.includes("IssueDetail") ? issue : pr] } : searches(variables, found).data;
    return new Response(JSON.stringify({ data }));
  };
  const board = await fetchBoard("t", ME);
  assert.deepEqual(ids(board), ["Issue-3", "PullRequest-1"]);
  assert.ok(board.nodes.every((n) => n.detailAt));
});

test("a guest's own topic is searched without a token and kept", async () => {
  const sent: RequestInit[] = [];
  let status = 403;
  globalThis.fetch = async (_url, init) => {
    sent.push(init!);
    return new Response(JSON.stringify({ items: [] }), { status });
  };
  await assert.rejects(fetchTopicPublic("llm"), /searches a minute/);
  status = 200;
  await fetchTopicPublic("llm");
  await fetchTopicPublic("llm");
  assert.equal(sent.length, 2); // a refusal isn't kept, an answer is
  assert.equal(new Headers(sent[1].headers).has("Authorization"), false);
});
