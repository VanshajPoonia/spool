"use client";

import { useEffect, useRef, useState } from "react";
import { askAfter, type Got } from "@/lib/ask";

const PICK_WAIT = 600;

/* One list from GitHub. A new key waits a moment first, which makes picks in a row cost one search. A null key asks nothing. */
export function useList<T>(ready: boolean, key: string | null, ask: (signal: AbortSignal) => Promise<T>) {
  const [again, setAgain] = useState({ key, times: 0 });
  const [got, setGot] = useState<{ at: string; got: Got<T> } | null>(null);
  const seen = useRef<string | null>(null);
  const times = again.key === key ? again.times : 0;
  const at = `${key}#${times}`;

  useEffect(() => {
    if (!ready) return;
    const picked = seen.current !== null && seen.current !== `${key}`;
    seen.current = `${key}`;
    if (key === null) return;
    return askAfter(picked ? PICK_WAIT : 0, ask, (g) => setGot({ at, got: g }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, at]);

  const mine = got?.at === at ? got.got : null;
  return {
    data: mine?.data ?? null,
    error: mine?.error ?? null,
    loading: key !== null && !mine,
    /** they pressed Try again and the answer isn't back yet */
    retrying: times > 0 && got?.at === `${key}#${times - 1}`,
    retry: () => setAgain({ key, times: times + 1 }),
  };
}
