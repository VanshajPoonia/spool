import assert from "node:assert/strict";
import { test } from "node:test";
import { diffBoards, snapOf, wholeEnough } from "../src/lib/changes";
import { classify } from "../src/lib/classify";
import { SAMPLE_LOGIN, sampleBoard } from "../src/lib/sample-board";

const NOW = Date.parse("2026-11-16T12:00:00Z");
const cls = (nodes: ReturnType<typeof sampleBoard>["nodes"], t = NOW) => nodes.map((n) => classify(n, SAMPLE_LOGIN, 14, t));

test("nothing changed, nothing reported, even days later", () => {
  const b = sampleBoard(NOW);
  const before = Object.fromEntries(cls(b.nodes).map((t) => [t.id, snapOf(t)]));
  assert.deepEqual(diffBoards(before, cls(b.nodes), SAMPLE_LOGIN, "x", {}), []);
  assert.deepEqual(diffBoards(before, cls(b.nodes, NOW + 2 * 86400000), SAMPLE_LOGIN, "x", {}), []);
});

test("each kind of change, one item per thread", () => {
  const b = sampleBoard(NOW);
  const before = Object.fromEntries(cls(b.nodes).map((t) => [t.id, snapOf(t)]));
  const next = structuredClone(b.nodes);
  const pick = (n: number) => next.find((x) => x.number === n)!;
  pick(640).state = "MERGED";
  pick(640).mergedAt = new Date(NOW).toISOString();
  pick(311).comments = { totalCount: 1, nodes: [{ author: { __typename: "User", login: "kit-o" }, createdAt: new Date(NOW).toISOString() }] };
  pick(97).commits!.nodes[0].commit.statusCheckRollup = { state: "FAILURE" };
  next.splice(next.findIndex((x) => x.number === 655), 1);
  next.push({ ...structuredClone(pick(84)), id: "new-1", number: 99 });
  const prior = { [pick(311).id]: { count: 2 } as never };
  const kinds = Object.fromEntries(diffBoards(before, cls(next), SAMPLE_LOGIN, "x", prior).map((c) => [c.num, c]));
  assert.equal(kinds[640].kind, "merged");
  assert.equal(kinds[311].kind, "reply");
  assert.equal(kinds[311].count, 3);
  assert.equal(kinds[97].kind, "ci-red");
  assert.equal(kinds[99].kind, "arrived");
  assert.equal(kinds[655].kind, "left");
});

test("a capped search dropping its oldest thread isn't news", () => {
  const b = sampleBoard(NOW);
  const before = Object.fromEntries(cls(b.nodes).map((t) => [t.id, snapOf(t)]));
  // #311 comes from your PRs, #655 from threads you commented on
  const after = cls(b.nodes.filter((n) => n.number !== 311 && n.number !== 655));
  const left = diffBoards(before, after, SAMPLE_LOGIN, "x", {}, ["commented"]);
  assert.deepEqual(left.map((c) => c.num), [311]);
  // a baseline saved before sources were kept can't be judged, so it says nothing
  const old = Object.fromEntries(Object.entries(before).map(([id, s]) => [id, { ...s, sources: undefined }]));
  assert.deepEqual(diffBoards(old, after, SAMPLE_LOGIN, "x", {}, ["commented"]), []);
});

test("your older PRs aren't news the first time the board reads them all", () => {
  const b = sampleBoard(NOW);
  const mine = b.nodes.find((n) => n.number === 311)!;
  const review = b.nodes.find((n) => n.number === 84)!;
  const before = Object.fromEntries(cls(b.nodes).map((t) => [t.id, snapOf(t)]));
  const after = cls([...b.nodes, { ...structuredClone(mine), id: "old-1", number: 12, sources: ["mine"] }, { ...structuredClone(review), id: "new-1", number: 99, sources: ["review"] }]);
  // a baseline from before sources were kept only knew 40 of them
  const old = Object.fromEntries(Object.entries(before).map(([id, s]) => [id, { ...s, sources: undefined }]));
  assert.deepEqual(diffBoards(old, after, SAMPLE_LOGIN, "x", {}).map((c) => c.num), [99]);
  assert.deepEqual(diffBoards(before, after, SAMPLE_LOGIN, "x", {}).map((c) => c.num), [12, 99]);
});

test("a board with a failed search only counts next to a full one", () => {
  const full = Object.fromEntries(cls(sampleBoard(NOW).nodes).map((t) => [t.id, snapOf(t)]));
  const old = Object.fromEntries(Object.entries(full).map(([id, s]) => [id, { ...s, sources: undefined }]));
  assert.equal(wholeEnough(undefined, null), true);
  assert.equal(wholeEnough(["mine"], null), false);
  assert.equal(wholeEnough(["mine"], old), false);
  assert.equal(wholeEnough(["mine"], full), true);
});
