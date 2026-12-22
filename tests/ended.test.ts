import assert from "node:assert/strict";
import { test } from "node:test";
import { findEnding } from "../src/lib/ended";

test("a finished season is a note, and a program that stopped is a problem", () => {
  const over = (text: string) => findEnding(text, 2026)?.over ?? null;
  assert.equal(over("KWoC 2026 has concluded. See you next winter."), false);
  assert.equal(over("The 2025 edition has ended, and mentors are resting"), false);
  assert.equal(over("The Google Season of Docs program has concluded after six great years 2019-2024"), true);
  assert.equal(over("Runs from Jan 1 - Mar 1, 2025 Social Winter of Code Season 5 Ended almost 2 years ago"), true);
  assert.equal(over("KWoC 2026 has concluded. The program itself was started by students at a club long ago and it is discontinued for good"), true);
  assert.equal(over("Our program has ended. © 2026 The Foundation"), true);
  assert.equal(over("Applications open in January"), null);
});
