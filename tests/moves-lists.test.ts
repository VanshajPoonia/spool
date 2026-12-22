import assert from "node:assert/strict";
import { test } from "node:test";
import { nextMoves } from "../src/lib/moves";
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
