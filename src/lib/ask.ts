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
