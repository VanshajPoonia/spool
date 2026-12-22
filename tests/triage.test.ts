import assert from "node:assert/strict";
import { test } from "node:test";
import { nearestRow, nextRow } from "../src/lib/triage";

const was = ["a", "b", "c", "d", "e"];

test("a row on screen is its own place, and j and k stop at the ends", () => {
  assert.equal(nearestRow({ id: "c", was }, was), "c");
  assert.deepEqual([nextRow({ id: "c", was }, was, 1), nextRow({ id: "c", was }, was, -1)], ["d", "b"]);
  assert.deepEqual([nextRow({ id: "e", was }, was, 1), nextRow({ id: "a", was }, was, -1)], ["e", "a"]);
});

test("when a filter hides the row, its place is the nearest one left and the later one on a tie", () => {
  assert.equal(nearestRow({ id: "c", was }, ["a", "d", "e"]), "d");
  assert.equal(nearestRow({ id: "c", was }, ["a", "b"]), "b");
  assert.equal(nearestRow({ id: "c", was }, ["b", "d"]), "d");
  assert.deepEqual([nextRow({ id: "c", was }, ["a", "e"], 1), nextRow({ id: "c", was }, ["a", "e"], -1)], ["e", "a"]);
  assert.equal(nextRow({ id: "d", was }, ["a", "b"], 1), "b");
});

test("with nothing picked yet, or no old neighbour left, it starts at the top", () => {
  assert.deepEqual([nextRow({ id: null, was: [] }, was, 1), nextRow({ id: null, was: [] }, was, -1)], ["a", "a"]);
  assert.equal(nearestRow({ id: "c", was }, ["x", "y"]), "x");
  assert.deepEqual([nearestRow({ id: "c", was }, []), nextRow({ id: "c", was }, [], 1)], [null, null]);
});
