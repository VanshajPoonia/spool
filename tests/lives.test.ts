import assert from "node:assert/strict";
import { test } from "node:test";
import { programsAnswered, SOON } from "../src/lib/lives";
import type { Programs } from "../src/lib/programs";

const full = {
  gsoc: { year: "2027", orgYear: "2026" },
  yc: { batch: "Spring 2027" },
  lfx: [{ id: "2027-01-Mar-May" }],
  launches: [{ title: "A launch" }],
  news: [{ title: "A post" }],
  ycOpen: { total: 1 },
} as unknown as Programs;

test("a source that failed is asked again after 5 minutes, and the page it is on stays prerendered", () => {
  assert.equal(SOON.revalidate, 300);
  // Under 5 minutes Next would drop the page from the prerender.
  assert.ok(SOON.expire > SOON.revalidate && SOON.expire <= 3600 && SOON.stale >= 300);
});

test("the front page comes back soon only for a date source, never for launches or news", () => {
  const quiet: Programs = { ...full, launches: [], news: [], ycOpen: null };
  assert.equal(programsAnswered(full), true);
  assert.equal(programsAnswered(quiet), true);
  assert.equal(programsAnswered({ ...full, gsoc: null }), false);
  assert.equal(programsAnswered({ ...full, gsoc: { ...full.gsoc!, orgYear: null } }), false);
  assert.equal(programsAnswered({ ...full, yc: null }), false);
  assert.equal(programsAnswered({ ...full, lfx: [] }), false);
});
