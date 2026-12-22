import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { paceLine, paceOf, type MergedPr, type Pace } from "../src/lib/pace";
import { fetchPaces } from "../src/lib/public-board";
import { noteUsage, paceStore, wipeAll } from "../src/lib/store";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86400000).toISOString();

const merged = (took: number, over: Partial<MergedPr> = {}): MergedPr => ({
  created_at: ago(took + 1),
  author_association: "CONTRIBUTOR",
  user: { login: "mara-k", type: "User" },
  pull_request: { merged_at: ago(1) },
  ...over,
});
const five = (took: number) => Array.from({ length: 5 }, () => merged(took));

type Fake = { items?: (repo: string) => MergedPr[]; status?: (repo: string) => number; total?: number; cut?: boolean };
const realFetch = globalThis.fetch;
let asked: string[] = [];
let urls: string[] = [];

function fakeGitHub(f: Fake = {}) {
  asked = [];
  urls = [];
  globalThis.fetch = (async (input: string) => {
    const q = new URL(input).searchParams.get("q")!;
    const repo = q.match(/repo:(\S+)/)![1];
    asked.push(q);
    urls.push(input);
    const status = f.status?.(repo) ?? 200;
    if (status === 0) throw new TypeError("fetch failed");
    if (status !== 200) return new Response("{}", { status });
    const items = f.items?.(repo) ?? five(6);
    return Response.json({ total_count: f.total ?? items.length, incomplete_results: f.cut ?? false, items });
  }) as typeof fetch;
}
async function paces(repos: string[], now = NOW, signal?: AbortSignal) {
  const got: Record<string, Pace> = {};
  await fetchPaces(repos, { now, signal, onPace: (repo, pace) => (got[repo] = pace) });
  return got;
}
afterEach(() => {
  globalThis.fetch = realFetch;
  paceStore.clear();
});

test("the median leaves out staff, bots and anything not merged", () => {
  const items = [
    ...[1, 2, 6, 8, 30].map((d) => merged(d)),
    merged(100, { author_association: "MEMBER" }),
    merged(100, { author_association: "OWNER" }),
    merged(100, { author_association: "COLLABORATOR" }),
    merged(100, { user: { login: "renovate", type: "Bot" } }),
    merged(100, { user: { login: "quarry-bot", type: "User" } }),
    merged(100, { pull_request: { merged_at: null } }),
  ];
  assert.deepEqual(paceOf(items), { merged: 5, days: 6 });
  assert.deepEqual(paceOf([...items, merged(9)]), { merged: 6, days: 7 }, "an even count takes the middle two");
  for (const kind of ["FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER", "NONE"]) assert.equal(paceOf(five(3).map((p) => ({ ...p, author_association: kind })))?.merged, 5, kind);
});

test("under five outside merges says nothing", () => {
  assert.equal(paceOf(five(3).slice(1)), null);
  assert.equal(paceOf([]), null);
});

test("the line says what was measured, for one day, none and many", () => {
  const line = (days: number, open: number) => paceLine({ merged: 9, days }, ago(open), NOW);
  assert.match(line(6, 20.6), /open for 20 days/, "whole days, like the line above it");
  assert.equal(line(6, 21), "Outside PRs merged here in the last 90 days took a median of 6 days. This one has been open for 21 days.");
  assert.equal(line(1, 1), "Outside PRs merged here in the last 90 days took a median of 1 day. This one has been open for 1 day.");
  assert.equal(line(0, 0), "Outside PRs merged here in the last 90 days took a median of less than a day. This one has been open for less than a day.");
  assert.equal(paceLine({ merged: 40, days: 2, capped: true }, ago(15), NOW), "Recently merged outside PRs here took a median of 2 days. This one has been open for 15 days.");
});

test("one search for each repo, asking for the last 90 days of merges, and none again that day", async () => {
  fakeGitHub();
  const got = await paces(["quarry-db/quarry", "quarry-db/quarry", "quarry-db/slate"]);
  assert.deepEqual(asked, ["repo:quarry-db/quarry is:pr is:merged merged:>2026-09-23", "repo:quarry-db/slate is:pr is:merged merged:>2026-09-23"]);
  assert.deepEqual(got["quarry-db/quarry"], { merged: 5, days: 6 });
  fakeGitHub();
  assert.equal(Object.keys(await paces(["quarry-db/quarry", "quarry-db/slate"], NOW + 3600e3)).length, 2);
  assert.equal(asked.length, 0);
  await paces(["quarry-db/quarry"], NOW + 86400000 + 1);
  assert.equal(asked.length, 1);
});

test("too few merges is an answer worth keeping too", async () => {
  fakeGitHub({ items: () => [] });
  assert.deepEqual(await paces(["quarry-db/quarry"]), {});
  await paces(["quarry-db/quarry"]);
  assert.equal(asked.length, 1);
});

test("a refusal ends the asking and what was kept still shows", async () => {
  for (const refusal of [403, 429]) {
    paceStore.clear();
    fakeGitHub();
    await paces(["quarry-db/kept"]);
    fakeGitHub({ status: () => refusal });
    const got = await paces(["quarry-db/a", "quarry-db/b", "quarry-db/kept"]);
    assert.deepEqual([asked.length, Object.keys(got)], [1, ["quarry-db/kept"]], String(refusal));
    fakeGitHub();
    await paces(["quarry-db/a"]);
    assert.equal(asked.length, 1, "a refusal isn't kept as an answer");
  }
});

test("a repo GitHub can't answer for shows nothing and the next one is still asked", async () => {
  for (const status of [422, 500, 0]) {
    paceStore.clear();
    fakeGitHub({ status: (repo) => (repo === "quarry-db/a" ? status : 200) });
    const got = await paces(["quarry-db/a", "quarry-db/b"]);
    assert.deepEqual([asked.length, Object.keys(got)], [2, ["quarry-db/b"]], String(status));
  }
});

test("nothing is asked when GitHub has said no searches are left", async () => {
  noteUsage("guest", "search", { remaining: 0, limit: 10, resetAt: new Date(Date.now() + 60e3).toISOString() });
  try {
    fakeGitHub();
    assert.deepEqual(await paces(["quarry-db/quarry"], Date.now()), {});
    assert.equal(asked.length, 0);
  } finally {
    noteUsage("guest", "search", { remaining: 10, limit: 10, resetAt: new Date(Date.now() + 60e3).toISOString() });
  }
});

test("the next look at a board always has its four searches left", async () => {
  const resetAt = new Date(Date.now() + 60e3).toISOString();
  const left = (remaining: number) => noteUsage("guest", "search", { remaining, limit: 10, resetAt });
  try {
    for (const [remaining, searches] of [[6, 2], [5, 1], [4, 0]]) {
      paceStore.clear();
      left(remaining);
      fakeGitHub();
      const answer = globalThis.fetch;
      globalThis.fetch = (async (input: string) => {
        left(remaining - asked.length - 1);
        return answer(input);
      }) as typeof fetch;
      await paces(["quarry-db/a", "quarry-db/b", "quarry-db/c"], Date.now());
      assert.equal(asked.length, searches, `${remaining} left`);
    }
  } finally {
    left(10);
  }
});

test("the merges asked for are the latest hundred", async () => {
  fakeGitHub();
  await paces(["quarry-db/quarry"]);
  const { searchParams } = new URL(urls[0]);
  assert.deepEqual(["per_page", "sort", "order"].map((k) => searchParams.get(k)), ["100", "updated", "desc"]);
});

test("a busy repo is measured on the merges read, and a search cut short says nothing", async () => {
  fakeGitHub({ total: 400 });
  assert.equal((await paces(["quarry-db/quarry"]))["quarry-db/quarry"].capped, true);
  paceStore.clear();
  fakeGitHub({ cut: true });
  assert.deepEqual(await paces(["quarry-db/quarry"]), {});
  assert.deepEqual(paceStore.read(), {});
});

test("leaving the page asks for no more", async () => {
  fakeGitHub();
  const leave = new AbortController();
  await fetchPaces(["quarry-db/a", "quarry-db/b"], { now: NOW, signal: leave.signal, onPace: () => leave.abort() });
  assert.equal(asked.length, 1);
  const late = new AbortController();
  fakeGitHub({ items: () => (late.abort(), five(6)) });
  await fetchPaces(["quarry-db/c"], { now: NOW, signal: late.signal, onPace: () => assert.fail("told a page that was left") });
  assert.equal(asked.length, 1);
});

test("thirty repos are kept at most, and erasing local data clears them", async () => {
  fakeGitHub();
  for (let i = 0; i < 31; i++) await paces([`quarry-db/r${i}`], NOW + i * 1000);
  const kept = Object.keys(paceStore.read());
  assert.equal(kept.length, 30);
  assert.ok(!kept.includes("quarry-db/r0"));
  wipeAll();
  assert.deepEqual(paceStore.read(), {});
});
