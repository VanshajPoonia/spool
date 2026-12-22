export type Got<T> = { data: T; error: null } | { data: null; error: string };

/* One request for a list. The function it returns drops it, whether it is still waiting or on its way. */
export function askAfter<T>(ms: number, ask: (signal: AbortSignal) => Promise<T>, land: (got: Got<T>) => void) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    ask(ctrl.signal).then(
      (data) => !ctrl.signal.aborted && land({ data, error: null }),
      (e) => !ctrl.signal.aborted && land({ data: null, error: e instanceof Error ? e.message : "Search failed." }),
    );
  }, ms);
  return () => {
    clearTimeout(timer);
    ctrl.abort();
  };
}

/** The key a list is on, and how often they pressed Try again there. */
export type Tries = { key: string | null; times: number };
export const triesOf = (was: Tries, key: string | null) => (was.key === key ? was.times : 0);
export const tryAgain = (was: Tries, key: string | null): Tries => ({ key, times: triesOf(was, key) + 1 });

/** A pick waits a moment, which makes picks in a row cost one search. Arriving and trying again don't. */
export const waitFor = (seen: string | null, key: string | null) => (seen !== null && seen !== `${key}` ? 600 : 0);

export const turnOf = (key: string | null, times: number) => `${key}#${times}`;

/** What a list shows now. An answer to another key or an earlier try is never shown as this one's. */
export function listNow<T>(key: string | null, times: number, last: { turn: string; got: Got<T> } | null) {
  const mine = last?.turn === turnOf(key, times) ? last.got : null;
  return {
    data: mine?.data ?? null,
    error: mine?.error ?? null,
    loading: key !== null && !mine,
    /** they pressed Try again and the answer isn't back yet */
    retrying: times > 0 && last?.turn === turnOf(key, times - 1),
  };
}
