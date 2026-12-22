import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { nextMoves, sinceLine } from "../src/lib/moves";
import { toNode, type PublicBoard, type PublicPr, type RestThreadEvent } from "../src/lib/public-board";
import { publicBoardStore, saveBoard, wipeAll } from "../src/lib/store";

const ME = "sample-dev";
/* Clock time where the visitor is, whatever zone the tests run in. December 22 2026 is a Tuesday. */
const local = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);

const node = (n: number, events: RestThreadEvent[] | null) =>
  toNode(
    {
      node_id: `PR_${n}`,
      number: n,
      title: `Change ${n}`,
      html_url: `https://github.com/quarry-db/quarry/pull/${n}`,
      repository_url: "https://api.github.com/repos/quarry-db/quarry",
      user: { login: ME, type: "User" },
      comments: 0,
      created_at: local(1).toISOString(),
      updated_at: local(20).toISOString(),
    },
    { changes: false, approved: false, failing: false },
    events,
  );
const said = (login: string, at: Date): RestThreadEvent => ({ event: "commented", created_at: at.toISOString(), user: { login, type: "User" } });
const quiet = (n: number): PublicPr => ({ node: node(n, [said(ME, local(20))]), read: true });
const replied = (n: number, at: Date): PublicPr => ({ node: node(n, [said("mara-k", at)]), read: true });
const board = (at: Date, prs: PublicPr[], over: Partial<PublicBoard> = {}): PublicBoard => ({ login: ME, at: at.toISOString(), total: prs.length, prs, missing: [], limited: false, failed: 0, ...over });

afterEach(() => {
  publicBoardStore.clear();
});

const zone = (name: string, run: () => void) => {
  const before = process.env.TZ;
  process.env.TZ = name;
  try {
    run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
};

test("the board of an earlier day is kept through today's checks, by the visitor's days", () => {
  zone("Asia/Kolkata", () => {
    const monday = board(local(21, 23, 50), [quiet(1)]);
    assert.equal(saveBoard(monday), null);
    assert.deepEqual(saveBoard(board(local(22, 0, 10), [quiet(2)])), monday, "twenty minutes later is a new day here");
    assert.deepEqual(saveBoard(board(local(22, 18), [quiet(3)])), monday);
    assert.deepEqual(publicBoardStore.read().earlier, monday);
    assert.equal(saveBoard(board(local(23, 9), []))?.at, local(22, 18).toISOString());
  });
  publicBoardStore.clear();
  zone("America/New_York", () => {
    saveBoard(board(local(21, 18), []));
    assert.equal(saveBoard(board(local(21, 20), [])), null, "the same day here, though not in UTC");
  });
});

test("another username never gets your earlier board, and erasing local data drops both", () => {
  saveBoard(board(local(21), [quiet(1)]));
  saveBoard(board(local(22), [quiet(1)]));
  assert.equal(saveBoard(board(local(22, 13), [], { login: "someone-else" })), null);
  assert.equal(saveBoard(board(local(23), [], { login: "Someone-Else" }))?.login, "someone-else");
  wipeAll();
  assert.deepEqual(publicBoardStore.read(), { board: null, earlier: null });
});

const since = (earlier: PublicBoard | null, now: PublicBoard, at = local(23)) => sinceLine(earlier, now, nextMoves(now, 14, at.getTime()).moves, at.getTime());

test("since an earlier day: what left the open list and who has replied", () => {
  const tuesday = board(local(22), [quiet(1), quiet(2), quiet(3), quiet(4)]);
  const today = board(local(23), [replied(2, local(22, 15)), replied(3, local(22, 16)), replied(4, local(21))]);
  assert.equal(since(tuesday, today), "Since Tuesday: 1 PR no longer on your open list, 2 PRs with a new reply.");
  assert.equal(since(tuesday, board(local(23), [quiet(1), quiet(2)])), "Since Tuesday: 2 PRs no longer on your open list.");
  assert.equal(since(tuesday, board(local(23), [quiet(1), quiet(2), quiet(3), replied(4, local(22, 15))])), "Since Tuesday: 1 PR with a new reply.");
  assert.equal(since(tuesday, board(local(23), tuesday.prs)), null, "nothing to report");
  assert.equal(since(null, today), null);
  assert.equal(since(tuesday, board(local(23), [], { login: "someone-else" })), null);
  assert.ok(!since(tuesday, today)!.includes("merged"));
});

test("a day more than six back is named by its date", () => {
  const before = board(local(16), [quiet(1)]);
  assert.match(since(before, board(local(23), []))!, /^Since Dec 16: /);
  assert.match(since(board(local(17), [quiet(1)]), board(local(23), []))!, /^Since Thursday: /);
});

test("a PR missing from a list GitHub didn't give in full isn't reported", () => {
  const full = board(local(22), [quiet(1), quiet(2)]);
  const short = [quiet(1)];
  assert.equal(since(full, board(local(23), short, { total: 130 })), null);
  assert.equal(since(full, board(local(23), short, { missing: ["some open PRs"] })), null);
  assert.equal(since({ ...full, total: 130 }, board(local(23), short)), null);
  assert.equal(since({ ...full, missing: ["some open PRs"] }, board(local(23), short)), null);
  assert.equal(since(full, board(local(23), [replied(1, local(22, 15))], { total: 130 })), "Since Tuesday: 1 PR with a new reply.", "a reply read today is still a reply");
  assert.match(since(full, board(local(23), short, { missing: ["approvals"] }))!, /1 PR no longer/);
});

test("a thread Spool didn't read is never a new reply", () => {
  const unread = node(1, null);
  unread.reviewDecision = "CHANGES_REQUESTED";
  unread.updatedAt = local(22, 15).toISOString();
  assert.equal(since(board(local(22), [quiet(1)]), board(local(23), [{ node: unread, read: false }])), null);
});

test("every new reply counts, not only the three on screen, and a check that failed isn't one", () => {
  const tuesday = board(local(22), [1, 2, 3, 4, 5].map(quiet));
  const failing = quiet(5);
  failing.node.commits!.nodes[0].commit.statusCheckRollup = { state: "FAILURE" };
  const today = board(local(23), [...[1, 2, 3, 4].map((n) => replied(n, local(22, 15))), failing]);
  assert.equal(since(tuesday, today), "Since Tuesday: 4 PRs with a new reply.");
});

test("a board saved before earlier boards were kept still loads", () => {
  publicBoardStore.write({ board: board(local(22, 9), []) } as unknown as ReturnType<typeof publicBoardStore.read>);
  assert.equal(saveBoard(board(local(22, 10), [])), null);
});
