import { classify } from "./classify";
import { isCold, isFailing, type PublicBoard, type PublicPr } from "./public-board";

/*
 * Your next three moves: people waiting on you first, then broken checks, then a merge or a reply worth
 * asking for, then drafts. A thread Spool didn't read is counted as not read, unless it's a draft, its checks fail
 * or changes were requested. GitHub's search says that much.
 */

export type MoveKind = "answer" | "fix" | "merge" | "ask" | "finish";
export type Move = {
  id: string;
  kind: MoveKind;
  /** what to do, as a short instruction */
  say: string;
  why: string;
  repo: string;
  num: number;
  title: string;
  url: string;
  createdAt: string;
  lastAt: string;
  /** days since a person last moved, or null when the thread wasn't read */
  quiet: number | null;
};

const ORDER: MoveKind[] = ["answer", "fix", "merge", "ask", "finish"];

function moveFor({ node: n, read }: PublicPr, login: string, staleDays: number, now: number): Move | "them" | "unread" {
  const at = { id: n.id, repo: n.repository.nameWithOwner, num: n.number, title: n.title, url: n.url, createdAt: n.createdAt, lastAt: n.updatedAt, quiet: null };
  if (n.isDraft) return { ...at, kind: "finish", say: "Finish the draft", why: "Still a draft, which tells reviewers to wait." };
  if (isFailing(n)) return { ...at, kind: "fix", say: "Fix the checks", why: "Checks are failing on the latest commit." };
  if (!read) {
    if (n.reviewDecision !== "CHANGES_REQUESTED") return "unread";
    return { ...at, kind: "answer", say: "Check the review", why: "Changes were requested. Spool couldn't read the thread, and you may have answered already." };
  }
  const t = classify(n, login, staleDays, now);
  const seen = { ...at, lastAt: t.lastAt, quiet: t.quietDays };
  if (t.next === "you") return { ...seen, kind: "answer", say: `Answer @${t.lastActor}`, why: t.reason };
  if (t.quietDays < staleDays || isCold(t.lastAt, now)) return "them";
  if (t.status === "APPROVED") return { ...seen, kind: "merge", say: "Ask about the merge", why: `Approved, then quiet for ${t.quietDays} days.` };
  return { ...seen, kind: "ask", say: "Read it, then ask", why: `You had the last word ${t.quietDays} days ago. Check that nobody asked you to wait.` };
}

export function nextMoves(board: PublicBoard, staleDays: number, now: number) {
  const moves: Move[] = [];
  const lists: Record<"later" | "them" | "unread" | "cold", PublicPr[]> = { later: [], them: [], unread: [], cold: [] };
  const prs = [...board.prs].sort((a, b) => b.node.updatedAt.localeCompare(a.node.updatedAt));
  for (const p of prs) {
    if (isCold(p.node.updatedAt, now)) {
      lists.cold.push(p);
      continue;
    }
    const m = moveFor(p, board.login, staleDays, now);
    if (typeof m === "string") lists[m].push(p);
    else moves.push(m);
  }
  // Newest first inside each kind, while the reviewer still has it in mind.
  moves.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.lastAt.localeCompare(a.lastAt));
  const later = new Set(moves.slice(3).map((m) => m.id));
  lists.later = prs.filter((p) => later.has(p.node.id));
  return {
    moves,
    top: moves.slice(0, 3),
    more: lists.later.length,
    /** the PRs behind each count, newest first */
    lists,
    them: lists.them.length,
    unread: lists.unread.length,
    cold: lists.cold.length,
    unlisted: Math.max(0, board.total - board.prs.length),
  };
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const LISTED = 30;

/** The lists under the moves. `rest` is how many a list counts and doesn't show, `cut` says GitHub's own list stopped at 100. */
export function prGroups(board: PublicBoard, out: ReturnType<typeof nextMoves>) {
  const { lists } = out;
  const unread = out.unread + out.unlisted;
  const groups = [
    { id: "later", name: `${plural(out.more, "more move")} after these`, count: out.more, prs: lists.later, cut: false },
    { id: "them", name: `${out.them} waiting on someone else`, count: out.them, prs: lists.them, cut: false },
    { id: "cold", name: `${out.cold} untouched for over 90 days`, count: out.cold, prs: lists.cold, cut: false },
    { id: "unread", name: `${unread} not read`, count: unread, prs: lists.unread, cut: out.unlisted > 0 && board.prs.length >= 100 },
  ].filter((g) => g.count > 0);
  // With no move to show, the first list opens by itself.
  const first = out.top.length ? undefined : groups.find((g) => g.prs.length > 0);
  return groups.map(({ count, ...g }) => {
    const prs = g.prs.slice(0, LISTED);
    return { ...g, prs, rest: prs.length ? count - prs.length : 0, open: g.id === first?.id };
  });
}

const DAY = 86400000;
const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/* A weekday name is only clear for six days back. */
function dayName(iso: string, now: number) {
  const then = new Date(iso);
  const back = Math.round((midnight(now) - midnight(then.getTime())) / DAY);
  return then.toLocaleDateString("en-US", back < 7 ? { weekday: "long" } : { month: "short", day: "numeric" });
}

/* A list GitHub gave in full. It takes two of those to say a PR has left it. */
const whole = (b: PublicBoard) => b.total <= b.prs.length && !b.missing.includes("some open PRs");

/* What happened since an earlier day. A PR off the list may be merged, closed or archived, so it is only "no longer" there. */
export function sinceLine(earlier: PublicBoard | null, board: PublicBoard, moves: Move[], now: number) {
  if (!earlier || earlier.login.toLowerCase() !== board.login.toLowerCase()) return null;
  const open = new Set(board.prs.map((p) => p.node.id));
  const gone = whole(earlier) && whole(board) ? earlier.prs.filter((p) => !open.has(p.node.id)).length : 0;
  const replies = moves.filter((m) => m.kind === "answer" && m.quiet !== null && Date.parse(m.lastAt) > Date.parse(earlier.at)).length;
  const news = [gone && `${gone} ${gone === 1 ? "PR" : "PRs"} no longer on your open list`, replies && `${replies} ${replies === 1 ? "PR" : "PRs"} with a new reply`].filter(Boolean);
  return news.length ? `Since ${dayName(earlier.at, now)}: ${news.join(", ")}.` : null;
}
