import assert from "node:assert/strict";
import { test } from "node:test";
import { nextMoves, prGroups } from "../src/lib/moves";
import { toNode, type PublicBoard, type PublicPr } from "../src/lib/public-board";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86400000).toISOString();

type Over = { draft?: boolean; read?: boolean; said?: string };
const pr = (number: number, updated: number, { draft = false, read = false, said }: Over = {}): PublicPr => ({
  node: toNode(
    {
      node_id: `PR_${number}`,
      number,
      title: `Change ${number}`,
      html_url: `https://github.com/quarry-db/quarry/pull/${number}`,
      repository_url: "https://api.github.com/repos/quarry-db/quarry",
      user: { login: "sample-dev", type: "User" },
      comments: 0,
      created_at: ago(updated + 5),
      updated_at: ago(updated),
      draft,
    },
    { changes: false, approved: false, failing: false },
    said ? [{ event: "commented", created_at: ago(updated), user: { login: said, type: "User" } }] : null,
  ),
  read,
});
const board = (prs: PublicPr[], total = prs.length): PublicBoard => ({ login: "sample-dev", at: ago(0), total, prs, missing: [], limited: false, failed: 0 });
const nums = (prs: PublicPr[]) => prs.map((p) => p.node.number);

test("every PR behind a count is in its list, newest first, and in no other", () => {
  const out = nextMoves(
    board([pr(2, 200), pr(1, 100, { draft: true }), pr(3, 2, { read: true, said: "sample-dev" }), pr(4, 3), pr(5, 1), ...[10, 6, 8, 7, 9].map((n) => pr(n, n, { draft: true }))], 14),
    14,
    NOW,
  );
  assert.deepEqual([nums(out.lists.cold), nums(out.lists.them), nums(out.lists.unread)], [[1, 2], [3], [5, 4]]);
  assert.deepEqual([nums(out.lists.later), out.more], [out.moves.slice(3).map((m) => m.num), 2]);
  assert.deepEqual([out.cold, out.them, out.unread, out.unlisted], [2, 1, 2, 4]);
  const shown = [...out.top.map((m) => m.id), ...Object.values(out.lists).flatMap((l) => l.map((p) => p.node.id))];
  assert.equal(new Set(shown).size, 10);
});

const groups = (b: PublicBoard) => prGroups(b, nextMoves(b, 14, NOW)).map((g) => [g.name, g.prs.length, g.rest, g.cut, g.open]);
const many = (n: number, days: number, from = 1) => Array.from({ length: n }, (_, i) => pr(from + i, days));

test("a list shows 30 and says how many it leaves out", () => {
  assert.deepEqual(groups(board([...many(30, 100), ...many(1, 3, 50)])), [
    ["30 untouched for over 90 days", 30, 0, false, true],
    ["1 not read", 1, 0, false, false],
  ]);
  assert.deepEqual(groups(board(many(35, 100))), [["35 untouched for over 90 days", 30, 5, false, true]]);
});

test("PRs GitHub never listed count as not read, and the newest 100 is said only when there were 100", () => {
  assert.deepEqual(groups(board(many(2, 3), 6)), [["6 not read", 2, 4, false, true]]);
  assert.deepEqual(groups(board(many(100, 3), 130)), [["130 not read", 30, 100, true, true]]);
  assert.deepEqual(groups(board([], 5)), [["5 not read", 0, 0, false, false]]);
});

test("with moves on screen every list starts folded", () => {
  const drafts = [1, 2, 3, 4].map((n) => pr(n, n, { draft: true }));
  assert.deepEqual(groups(board([...drafts, pr(9, 100)])), [
    ["1 more move after these", 1, 0, false, false],
    ["1 untouched for over 90 days", 1, 0, false, false],
  ]);
});
