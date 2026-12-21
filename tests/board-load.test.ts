import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchBoard, type RawNode, type Source } from "../src/lib/github";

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

type Vars = Partial<Record<Source, string>> & { ids?: string[] };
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

test("a null result among the others drops only itself", async () => {
  fakeGitHub((v) => searches(v, { ...FOUND, mine: [thread(1), null, thread(2)] }));
  const board = await fetchBoard("t", ME);
  assert.deepEqual(ids(board), ALL);
});
