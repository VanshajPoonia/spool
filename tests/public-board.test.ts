import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { nextMoves } from "../src/lib/moves";
import { fetchPublicBoard, pickReads, READ_MAX, toNode, type PublicPr, type RestPr, type RestThreadEvent } from "../src/lib/public-board";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86400000).toISOString();
const ME = "sample-dev";
const NONE = { changes: false, approved: false, failing: false };

const pr = (number: number, updated: number, over: Partial<RestPr> = {}): RestPr => ({
  node_id: `PR_${number}`,
  number,
  title: `Change ${number}`,
  html_url: `https://github.com/quarry-db/quarry/pull/${number}`,
  repository_url: "https://api.github.com/repos/quarry-db/quarry",
  user: { login: ME, type: "User" },
  comments: 0,
  created_at: ago(updated + 5),
  updated_at: ago(updated),
  draft: false,
  ...over,
});
const push = (days: number): RestThreadEvent => ({ event: "committed", committer: { date: ago(days) } });
const said = (login: string, days: number, type = "User"): RestThreadEvent => ({ event: "commented", created_at: ago(days), user: { login, type } });
const reviewed = (login: string, days: number, state: string): RestThreadEvent => ({ event: "reviewed", submitted_at: ago(days), state, user: { login, type: "User" } });

type Fake = { all: RestPr[]; changes?: number[]; approved?: number[]; failing?: number[]; threads?: Record<number, RestThreadEvent[]>; pages?: Record<number, RestThreadEvent[][]>; coreLimit?: number; searchStatus?: (q: string) => number; total?: number };
const realFetch = globalThis.fetch;
let calls: string[] = [];
let auth: (string | null)[] = [];

function fakeGitHub(f: Fake) {
  calls = [];
  auth = [];
  let core = 0;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push(url.pathname + url.search);
    auth.push(new Headers(init?.headers).get("authorization"));
    if (url.pathname === "/search/issues") {
      const q = url.searchParams.get("q")!;
      const status = f.searchStatus?.(q) ?? 200;
      if (status !== 200) return new Response("{}", { status });
      const only = q.includes("review:changes_requested") ? (f.changes ?? []) : q.includes("review:approved") ? (f.approved ?? []) : q.includes("status:failure") ? (f.failing ?? []) : null;
      const items = only ? f.all.filter((p) => only.includes(p.number)) : f.all;
      return Response.json({ total_count: only ? items.length : (f.total ?? items.length), incomplete_results: false, items });
    }
    if (++core > (f.coreLimit ?? 60)) return new Response("{}", { status: 403 });
    const number = Number(url.pathname.split("/")[5]);
    const pages = f.pages?.[number];
    if (!pages) return Response.json(f.threads?.[number] ?? []);
    const link = `<https://api.github.com/x?per_page=100&page=${pages.length}>; rel="last"`;
    return Response.json(pages[Number(url.searchParams.get("page") ?? 1) - 1], { headers: { link } });
  }) as typeof fetch;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("three moves: people first, then checks, then a merge worth asking about", async () => {
  fakeGitHub({
    all: [pr(1, 1), pr(2, 2), pr(3, 3), pr(4, 20), pr(5, 30), pr(6, 4, { draft: true })],
    failing: [3],
    approved: [4],
    threads: {
      1: [push(3), said("mara-k", 1)],
      2: [push(2)],
      4: [push(25), reviewed("tomasz", 20, "approved")],
      5: [push(40), said(ME, 30)],
    },
  });
  const out = nextMoves(await fetchPublicBoard(ME, { staleDays: 14, now: NOW }), 14, NOW);
  assert.deepEqual(out.top.map((m) => [m.num, m.say, m.quiet]), [
    [1, "Answer @mara-k", 1],
    [3, "Fix the checks", null],
    [4, "Ask about the merge", 20],
  ]);
  assert.deepEqual([out.more, out.them, out.unread, out.cold], [2, 1, 0, 0]);
});

test("no token and no other host: every call goes to GitHub without an Authorization header", async () => {
  fakeGitHub({ all: [pr(1, 1)], threads: { 1: [push(1)] } });
  await fetchPublicBoard(ME, { staleDays: 14, now: NOW });
  assert.ok(calls.length === 5 && auth.every((a) => a === null));
});

test("bots never have the last word", async () => {
  fakeGitHub({ all: [pr(1, 1)], threads: { 1: [push(9), said("mara-k", 8), said(ME, 7), said("ci-bot", 3), said("app", 2, "Bot"), said("codecov-commenter", 1), said("ci-bot", 1)] } });
  const out = nextMoves(await fetchPublicBoard(ME, { staleDays: 14, now: NOW }), 14, NOW);
  assert.deepEqual([out.top.length, out.them], [0, 1]);
});

test("a thread that wasn't read is never called your move or theirs", async () => {
  fakeGitHub({ all: [pr(1, 1), pr(2, 2), pr(3, 3)], changes: [2], coreLimit: 0 });
  const board = await fetchPublicBoard(ME, { staleDays: 14, now: NOW });
  const out = nextMoves(board, 14, NOW);
  assert.equal(board.limited, true);
  assert.deepEqual(out.top.map((m) => [m.num, m.say]), [[2, "Check the review"]]);
  assert.deepEqual([out.them, out.unread], [0, 2]);
});

test("a long thread is read when nothing is skipped, and unknown when only bots are on its last page", async () => {
  const first = [push(9), said("mara-k", 2)];
  const bots = [said("ci-bot", 1)];
  fakeGitHub({ all: [pr(1, 1), pr(2, 1), pr(3, 1)], pages: { 1: [first, bots], 2: [first, [], bots], 3: [[push(9)], [], [said("tomasz", 1)]] } });
  const out = nextMoves(await fetchPublicBoard(ME, { staleDays: 14, now: NOW }), 14, NOW);
  assert.deepEqual(out.top.map((m) => m.say).sort(), ["Answer @mara-k", "Answer @tomasz"]);
  assert.equal(out.unread, 1);
});

test("reads stay inside the budget and keep a third for quiet threads", () => {
  const mk = (n: number, days: number, changes = false): PublicPr => ({ node: toNode(pr(n, days), { ...NONE, changes }, null), read: false });
  const many = [...Array.from({ length: 50 }, (_, i) => mk(i, i / 10)), ...Array.from({ length: 20 }, (_, i) => mk(100 + i, 15 + i)), mk(200, 40, true), mk(201, 91)];
  const picked = pickReads(many, 14, NOW).map((p) => p.node.number);
  assert.equal(picked.length, READ_MAX);
  assert.equal(picked[0], 200);
  assert.equal(picked.filter((n) => n >= 100 && n < 200).length, 4);
  assert.ok(!picked.includes(201));
  assert.equal(pickReads(many.slice(0, 5), 14, NOW).length, 5);
});

test("an unchanged thread costs no read the second time", async () => {
  const f: Fake = { all: [pr(1, 1), pr(2, 2)], threads: { 1: [push(3), said("mara-k", 1)], 2: [push(2)] } };
  fakeGitHub(f);
  const first = await fetchPublicBoard(ME, { staleDays: 14, now: NOW });
  fakeGitHub({ ...f, all: [pr(1, 1), pr(2, 0)] });
  const second = await fetchPublicBoard(ME, { staleDays: 14, now: NOW, previous: first });
  assert.equal(calls.filter((c) => c.includes("/timeline")).length, 1);
  assert.equal(nextMoves(second, 14, NOW).top[0].say, "Answer @mara-k");
  fakeGitHub(f);
  await fetchPublicBoard("someone-else", { staleDays: 14, now: NOW, previous: first });
  assert.equal(calls.filter((c) => c.includes("/timeline")).length, 2);
});

test("a failed side search is named, a failed main search stops, and an unknown name says so", async () => {
  fakeGitHub({ all: [pr(1, 1)], threads: { 1: [push(1)] }, searchStatus: (q) => (q.includes("status:failure") ? 403 : 200) });
  assert.deepEqual((await fetchPublicBoard(ME, { staleDays: 14, now: NOW })).missing, ["failing checks"]);
  fakeGitHub({ all: [], searchStatus: () => 403 });
  await assert.rejects(fetchPublicBoard(ME, { staleDays: 14, now: NOW }), /10 searches a minute/);
  fakeGitHub({ all: [], searchStatus: () => 422 });
  await assert.rejects(fetchPublicBoard("nobody", { staleDays: 14, now: NOW }), /no public account/);
});

test("old PRs are counted and never suggested, and more than 100 is said", async () => {
  fakeGitHub({ all: [pr(1, 200), pr(2, 95, { draft: true })], total: 130 });
  const out = nextMoves(await fetchPublicBoard(ME, { staleDays: 14, now: NOW }), 14, NOW);
  assert.deepEqual([out.top.length, out.cold, out.unlisted], [0, 2, 128]);
});
