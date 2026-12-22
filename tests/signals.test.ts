import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchDiscovery, fetchFirstIssues, fetchTopicPublic } from "../src/lib/github";

test("every search for Discover stops when they pick something else", async (t) => {
  const real = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = real;
  });
  const { signal } = new AbortController();
  let signals: unknown[] = [];
  globalThis.fetch = async (url, init) => {
    signals.push(init?.signal);
    if (String(url).includes("/search/")) return Response.json({ items: [] });
    const { q } = (JSON.parse(String(init?.body)) as { variables: { q?: string } }).variables;
    return Response.json({ data: q ? { names: { nodes: [{ nameWithOwner: "a/b" }] } } : { q0: { nodes: [] }, r0: { nodes: [] } } });
  };
  for (const [ask, calls] of [
    [() => fetchTopicPublic("signal-test", signal), 1],
    [() => fetchDiscovery("t", ["go"], signal), 1],
    [() => fetchFirstIssues("t", ["go"], signal), 2],
  ] as const) {
    signals = [];
    await ask();
    assert.equal(signals.length, calls);
    assert.ok(signals.every((s) => s === signal), String(ask));
  }
});
