import assert from "node:assert/strict";
import { test } from "node:test";
import { askAfter, listNow, triesOf, tryAgain, turnOf, waitFor, type Got } from "../src/lib/ask";

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/* A list whose answers come when the test says so. `open` counts requests nobody has answered or dropped. */
function list() {
  const asked: string[] = [];
  const landed: Got<string>[] = [];
  const answer: Record<string, (v: string) => void> = {};
  const state = { open: 0, most: 0 };
  const ask = (name: string, ms: number) =>
    askAfter(
      ms,
      (signal) => {
        asked.push(name);
        state.most = Math.max(state.most, ++state.open);
        return new Promise<string>((done, fail) => {
          answer[name] = (v) => (state.open--, done(v));
          signal.addEventListener("abort", () => (state.open--, fail(new Error("aborted"))));
        });
      },
      (g) => landed.push(g),
    );
  return { ask, asked, landed, answer, state };
}

test("picks in a row ask once, for the last of them", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const l = list();
  const dropA = l.ask("java", 600);
  t.mock.timers.tick(400);
  dropA();
  l.ask("java,python", 600);
  t.mock.timers.tick(599);
  assert.deepEqual(l.asked, []);
  t.mock.timers.tick(1);
  assert.deepEqual(l.asked, ["java,python"]);
  l.answer["java,python"]("both");
  await settle();
  assert.deepEqual(l.landed, [{ data: "both", error: null }]);
});

test("a new pick drops the request on its way, and the old answer never lands", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const l = list();
  const drop = l.ask("java", 0);
  t.mock.timers.tick(0);
  drop();
  l.ask("go", 600);
  t.mock.timers.tick(600);
  l.answer.go("go issues");
  await settle();
  assert.deepEqual([l.asked, l.landed, l.state.most], [["java", "go"], [{ data: "go issues", error: null }], 1]);
});

test("a failure lands as its sentence", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const landed: Got<string>[] = [];
  askAfter(0, () => Promise.reject(new Error("GitHub is resting.")), (g: Got<string>) => landed.push(g));
  t.mock.timers.tick(0);
  await settle();
  assert.deepEqual(landed, [{ data: null, error: "GitHub is resting." }]);
});

test("an answer that comes after its list was dropped is never shown", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const landed: Got<string>[] = [];
  let answer: (v: string) => void = () => {};
  // This one doesn't look at the signal, like a request that was already read when they picked.
  const drop = askAfter(0, () => new Promise<string>((done) => (answer = done)), (g) => landed.push(g));
  t.mock.timers.tick(0);
  drop();
  answer("java issues");
  await settle();
  assert.deepEqual(landed, []);
});

test("only a pick waits, not arriving and not trying again", () => {
  assert.deepEqual([waitFor(null, "python"), waitFor("python", "python"), waitFor("python", "java"), waitFor("null", "java")], [0, 0, 600, 600]);
});

test("a list shows only the answer to its own key and try", () => {
  const good = { turn: turnOf("java", 0), got: { data: "java issues", error: null } as Got<string> };
  assert.deepEqual(listNow("java", 0, good), { data: "java issues", error: null, loading: false, retrying: false });
  assert.deepEqual(listNow("go", 0, good), { data: null, error: null, loading: true, retrying: false });
  assert.deepEqual(listNow(null, 0, good), { data: null, error: null, loading: false, retrying: false });
});

test("Try again is a new turn, and only for the key it was pressed on", () => {
  const failed = { turn: turnOf("java", 0), got: { data: null, error: "Resting." } as Got<string> };
  const once = tryAgain({ key: "python", times: 4 }, "java");
  assert.deepEqual(once, { key: "java", times: 1 });
  assert.deepEqual(listNow("java", triesOf(once, "java"), failed), { data: null, error: null, loading: true, retrying: true });
  assert.equal(tryAgain(once, "java").times, 2);
  assert.equal(triesOf(once, "go"), 0);
});
