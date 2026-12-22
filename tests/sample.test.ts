import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleFollowing } from "../src/lib/follow";
import { sampleLogPrs } from "../src/lib/logbook";
import { isInvented, sampleBoard, sampleFirstIssues, sampleHistory, sampleWatched } from "../src/lib/sample-board";

const NOW = Date.parse("2026-12-22T12:00:00Z");

test("every GitHub link in the sample data is known to be invented", () => {
  const following = sampleFollowing(NOW);
  const data = [sampleBoard(NOW), sampleHistory(NOW), sampleWatched(NOW), sampleFirstIssues(NOW), sampleLogPrs(NOW), following];
  const urls = [...JSON.stringify(data).matchAll(/https:\/\/github\.com[^"]*/g)].map((m) => m[0]);
  // Following links to whoever you follow, by name.
  urls.push(...following.follows.map((f) => `https://github.com/${f.target}`));
  assert.ok(urls.length > 100);
  assert.deepEqual(urls.filter((u) => !isInvented(u)), []);
});

test("real links still open", () => {
  const real = ["https://github.com/rust-lang/rust", "https://github.com/settings/tokens", "https://summerofcode.withgoogle.com/", "http://127.0.0.1:3100/board/plan", "mailto:a@b.c", ""];
  assert.deepEqual(real.filter(isInvented), []);
});
