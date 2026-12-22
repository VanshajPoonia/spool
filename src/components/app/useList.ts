"use client";

import { useEffect, useRef, useState } from "react";
import { askAfter, listNow, triesOf, tryAgain, turnOf, waitFor, type Got, type Tries } from "@/lib/ask";

/* One list from GitHub, asked for again whenever its key changes. A null key asks nothing. */
export function useList<T>(ready: boolean, key: string | null, ask: (signal: AbortSignal) => Promise<T>) {
  const [tries, setTries] = useState<Tries>({ key, times: 0 });
  const [last, setLast] = useState<{ turn: string; got: Got<T> } | null>(null);
  const seen = useRef<string | null>(null);
  const times = triesOf(tries, key);
  const turn = turnOf(key, times);

  useEffect(() => {
    if (!ready) return;
    const wait = waitFor(seen.current, key);
    seen.current = `${key}`;
    if (key === null) return;
    return askAfter(wait, ask, (got) => setLast({ turn, got }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, turn]);

  return { ...listNow(key, times, last), retry: () => setTries((was) => tryAgain(was, key)) };
}
