import type { CheckNote } from "./github";

const NOT_PASSED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);
const RUNNING = new Set(["PENDING", "EXPECTED", "QUEUED", "IN_PROGRESS", "WAITING", "REQUESTED"]);

export type RawContext =
  | { __typename: "CheckRun"; name: string; conclusion: string | null; status: string; detailsUrl: string | null }
  | { __typename: "StatusContext"; context: string; state: string; targetUrl: string | null };

export function checkNotes(contexts: (RawContext | null)[]): CheckNote[] {
  return contexts.flatMap((c): CheckNote[] => {
    if (!c) return []; // a check this token can't read
    const name = c.__typename === "CheckRun" ? c.name : c.context;
    const st = c.__typename === "CheckRun" ? (c.conclusion ?? c.status) : c.state;
    const url = c.__typename === "CheckRun" ? c.detailsUrl : c.targetUrl;
    if (NOT_PASSED.has(st)) return [{ name, state: "fail", url }];
    if (RUNNING.has(st)) return [{ name, state: "wait", url }];
    return [];
  });
}
