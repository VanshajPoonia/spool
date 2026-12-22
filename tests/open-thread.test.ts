import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { OPEN_THREAD, openThread } from "../src/components/app/openThread";

const g = globalThis as { window?: unknown };
afterEach(() => {
  delete g.window;
});

/* A window with an address and nothing else, so anything more than an event would throw. */
function onPage(pathname: string) {
  const sent: string[] = [];
  const pushed: string[] = [];
  const bus = new EventTarget();
  bus.addEventListener(OPEN_THREAD, (e) => sent.push((e as CustomEvent<string>).detail));
  g.window = { location: { pathname }, dispatchEvent: (e: Event) => bus.dispatchEvent(e) };
  return { sent, pushed, push: (href: string) => pushed.push(href) };
}

test("on the board a thread is handed over, because a push there changes nothing", () => {
  const w = onPage("/board");
  openThread("PR_1", w.push);
  openThread("PR_2", w.push);
  assert.deepEqual([w.sent, w.pushed], [["PR_1", "PR_2"], []]);
});

test("anywhere else it goes to the board with the thread in the address", () => {
  const w = onPage("/board/plan");
  openThread("PR/1#=", w.push);
  assert.deepEqual([w.sent, w.pushed], [[], ["/board#thread=PR%2F1%23%3D"]]);
});
