import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { getJson, getLive } from "../src/lib/http";

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
const answer = (fn: (init?: RequestInit) => Response | Promise<Response>) => {
  globalThis.fetch = (async (_url: string, init?: RequestInit) => fn(init)) as typeof fetch;
};
const NOT_NOW = "Spool couldn't get this just now. Try again in a minute.";
const NO_LINE = "Couldn't reach Spool. Check your connection and try again.";

test("a good answer is read as it is", async () => {
  answer(() => Response.json({ live: true }));
  assert.deepEqual(await getJson("/api/discover"), { live: true });
});

test("an error page gives a sentence and never a parser's words", async () => {
  answer(() => new Response("Internal Server Error", { status: 500 }));
  await assert.rejects(getJson("/api/discover"), { message: NOT_NOW });
  // a proxy's page, or an answer cut off half way, can come with a 200
  answer(() => new Response("<!doctype html>", { status: 200 }));
  await assert.rejects(getJson("/api/discover"), { message: NOT_NOW });
});

test("a dropped connection says so", async () => {
  answer(() => Promise.reject(new TypeError("Failed to fetch")));
  await assert.rejects(getJson("/api/discover"), { message: NO_LINE });
});

test("a visitor who moved on is an abort and not a failure", async () => {
  const ctrl = new AbortController();
  answer((init) => new Promise((_, fail) => init?.signal?.addEventListener("abort", () => fail(init.signal!.reason))));
  const asked = getJson("/api/discover", ctrl.signal);
  ctrl.abort();
  await assert.rejects(asked, { name: "AbortError" });
});

test("a search GitHub refused is a failure and never an empty list", async () => {
  answer(() => Response.json({ issues: [], live: false }));
  await assert.rejects(getLive("/api/first-issues"), { message: "GitHub isn't answering searches right now. Try again in a minute." });
  answer(() => Response.json({ issues: [], live: true }));
  assert.deepEqual(await getLive("/api/first-issues"), { issues: [], live: true });
});
