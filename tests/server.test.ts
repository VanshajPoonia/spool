import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test, type TestContext } from "node:test";

/* programs.ts runs on Next's server. Here its two Next imports are stubs, so the real functions can be called. */
type Next = (at: string, ctx: unknown) => unknown;
const STUB = "file:///next-stub.cjs";
(nodeModule as unknown as { registerHooks(h: object): void }).registerHooks({
  resolve: (spec: string, ctx: unknown, next: Next) => (spec === "server-only" || spec === "next/cache" ? { url: STUB, format: "commonjs", shortCircuit: true } : next(spec, ctx)),
  load: (url: string, ctx: unknown, next: Next) => (url === STUB ? { format: "commonjs", source: "exports.cacheLife = (life) => globalThis.lives.push(life);", shortCircuit: true } : next(url, ctx)),
});
const lives: unknown[] = [];
(globalThis as unknown as { lives: unknown[] }).lives = lives;
const server = () => import("../src/lib/programs");

/* How long the answer of one cached function is kept. The function itself decides last, after the ones inside it. */
async function kept(ask: () => Promise<unknown>) {
  lives.length = 0;
  await ask();
  return lives.at(-1);
}

type Req = { q: string; token: string | null; path: string };

/* Answers every search and keeps what was asked. */
function github(t: TestContext, token: string | null, answer: (r: Req) => Response) {
  const asked: Req[] = [];
  const real = { fetch: globalThis.fetch, token: process.env.GITHUB_TOKEN };
  if (token) process.env.GITHUB_TOKEN = token;
  else delete process.env.GITHUB_TOKEN;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const vars = init?.body ? (JSON.parse(String(init.body)) as { variables: Record<string, string> }).variables : {};
    const r = { q: url.searchParams.get("q") ?? Object.values(vars)[0], token: new Headers(init?.headers).get("Authorization"), path: url.pathname };
    asked.push(r);
    return answer(r);
  };
  t.after(() => {
    globalThis.fetch = real.fetch;
    if (real.token === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = real.token;
  });
  return asked;
}

const restRepo = (full_name: string, topics: string[] = []) => ({ full_name, description: null, stargazers_count: 90, language: "Go", created_at: "2026-11-01T00:00:00Z", html_url: "u", topics });
const restIssue = (number: number) => ({ node_id: `n${number}`, number, title: "t", html_url: "u", created_at: "2026-12-01T00:00:00Z", comments: 0, repository_url: "https://api.github.com/repos/a/b" });
const names = (...list: string[]) => Response.json({ data: { names: { nodes: list.map((nameWithOwner) => ({ nameWithOwner })) } } });

const publicSearch = (r: Req) => Response.json({ items: r.path.endsWith("/repositories") ? [restRepo("a/b")] : [restIssue(1)] });

test("without a token only issues nobody commented on are asked for", async (t) => {
  const { firstIssues } = await server();
  const asked = github(t, null, publicSearch);
  const list = await firstIssues(["go"]);
  assert.deepEqual([list.issues.map((i) => i.id), list.live], [["n1"], true]);
  assert.match(asked[1].q, /^is:issue is:open label:"good first issue" no:assignee -linked:pr comments:0 created:>\S+ repo:a\/b$/);
  assert.ok(asked.every((r) => r.token === null));
});

test("a server token GitHub no longer takes falls back to the public search, and any other failure doesn't", async (t) => {
  const { firstIssues } = await server();
  let status = 401;
  const asked = github(t, "old", (r) => (r.path === "/graphql" ? new Response("", { status }) : publicSearch(r)));
  assert.deepEqual((await firstIssues(["go"])).issues.map((i) => i.id), ["n1"]);
  assert.deepEqual(asked.map((r) => r.token), ["Bearer old", null, null]);
  status = 502;
  asked.length = 0;
  assert.equal((await firstIssues(["go"])).live, false);
  assert.equal(asked.length, 1);
});

test("half an answer on the server's token is refused", async (t) => {
  const { firstIssues } = await server();
  github(t, "t", (r) => (r.q.startsWith("language:") ? names("a/b") : Response.json({ data: { q0: { nodes: [] } }, errors: [{ message: "Resource limits" }] })));
  assert.equal((await firstIssues(["go"])).live, false);
});

test("the time shown is the oldest check, for three languages at most", async (t) => {
  const { firstIssues } = await server();
  const asked = github(t, "t", () => names());
  const start = Date.parse("2026-12-22T12:00:00Z");
  let calls = 0;
  t.mock.method(Date, "now", () => start + calls++ * 60000);
  const list = await firstIssues(["go", "rust", "zig", "java"]);
  assert.equal(list.fetchedAt, "2026-12-22T12:00:00.000Z");
  assert.equal(asked.length, 3);
});

test("a language that failed is not passed off as one with nothing to list", async (t) => {
  const { firstIssues } = await server();
  let found = false;
  github(t, null, (r) => (r.q.includes("language:rust") ? new Response("", { status: 403 }) : r.path.endsWith("/repositories") && !found ? Response.json({ items: [] }) : publicSearch(r)));
  assert.deepEqual([(await firstIssues(["go", "rust"])).live, (await firstIssues(["go"])).live], [false, true]);
  found = true;
  assert.equal((await firstIssues(["go", "rust"])).live, true);
});

test("only a list with every language in it is shared between visitors", async (t) => {
  const { firstIssues } = await server();
  github(t, null, (r) => (r.q.includes("language:rust") ? new Response("", { status: 403 }) : publicSearch(r)));
  const whole = async (langs: string[]) => (await firstIssues(langs)).whole;
  assert.deepEqual([await whole(["go"]), await whole(["go", "rust"]), await whole(["rust"])], [true, false, false]);
});

test("the server's young repos are small and not adult, with a token and without", async (t) => {
  const { discover } = await server();
  const node = (nameWithOwner: string, topic: string) => ({ nameWithOwner, description: null, url: "u", stargazerCount: 90, createdAt: "", primaryLanguage: null, repositoryTopics: { nodes: [{ topic: { name: topic } }] } });
  for (const token of [null, "t"]) {
    const asked = github(t, token, () => Response.json(token ? { data: { search: { nodes: [node("a/park", "rule34"), node("a/tool", "cli")] } } } : { items: [restRepo("a/park", ["rule34"]), restRepo("a/tool")] }));
    assert.deepEqual((await discover(["cli"])).repos.map((r) => r.full), ["a/tool"]);
    assert.match(asked[0].q, / stars:26\.\.2999 archived:false/);
  }
});

const LFX = "| Activity | Dates (2027) |\n|---|---|\n| Mentee Applications Open | Wed, Feb 3, 00:00 UTC - Tue, Feb 16, 23:59 UTC |";
/* Every outside source the pages read, answering well. */
const sources = ({ path }: Req) => {
  if (path === "/api/program/") return Response.json([{ slug: "2027", phase: "program_announce", is_active: true, milestones: [] }]);
  if (path.endsWith("/organizations/")) return Response.json([{ name: "A", slug: "a", tagline: "" }]);
  if (path === "/apply") return new Response('"batch_name_long":"Spring 2027","deadline":"February 15"');
  if (path.startsWith("/cncf/mentoring/")) return new Response(LFX);
  if (path.endsWith("/repositories")) return Response.json({ items: [] });
  return path.endsWith(".json") ? Response.json([]) : new Response("<feed></feed>");
};
const down = () => new Response("", { status: 503 });

test("a source that answered is kept for hours, and one that failed for 5 minutes", async (t) => {
  const p = await server();
  const { SOON } = await import("../src/lib/lives");
  let answer: (r: Req) => Response = sources;
  github(t, null, (r) => answer(r));
  const readers = { ...p, topic: () => p.discoverTopic("cli", "2026-07-01"), search: () => p.discover(["cli"]) };
  for (const name of ["getGsoc", "getGsocBrowser", "getYC", "getLfxTerms", "getLaunches", "getProgramNews", "getYcOpenSource", "getPrograms", "topic", "search"] as const) {
    answer = sources;
    assert.equal(await kept(readers[name]), "hours", name);
    answer = down;
    assert.deepEqual(await kept(readers[name]), SOON, name);
  }
});

test("Product Hunt and the blogs never shorten the front page's life, and a missing date does", async (t) => {
  const { getPrograms } = await server();
  const { SOON } = await import("../src/lib/lives");
  let broken = /^\/feed|\/feed\/$|feed\.xml$|\/posts\/default$|\.json$/;
  github(t, null, (r) => (broken.test(r.path) ? down() : sources(r)));
  assert.equal(await kept(getPrograms), "hours");
  for (broken of [/^\/apply$/, /^\/cncf\//, /organizations/]) assert.deepEqual(await kept(getPrograms), SOON, String(broken));
});
