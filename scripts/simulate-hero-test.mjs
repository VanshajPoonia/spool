// Sends simulated visitors through the hero experiment. Both versions share the same rates, so no real winner exists.
import { Flagsmith } from "@flagsmith/nodejs";

const key = process.env.FLAGSMITH_SERVER_KEY;
if (!key) throw new Error("Set FLAGSMITH_SERVER_KEY to a server-side key for the environment to test.");

const VISITORS = Number(process.env.VISITORS ?? 400);
const RATES = { board_opened: 0.28, token_connected: 0.06 };

// Small seeded generator so a run can be repeated.
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);

const flagsmith = new Flagsmith({ environmentKey: key, enableEvents: true });
const seen = { control: 0, demo: 0 };

for (let i = 0; i < VISITORS; i++) {
  const id = `sim-${i}`;
  const flag = await flagsmith.getExperimentFlag("hero_lead", id);
  seen[flag.value === "demo" ? "demo" : "control"]++;
  for (const [event, rate] of Object.entries(RATES)) {
    if (rand() < rate) flagsmith.trackEvent(event, { identifier: id });
  }
}

await flagsmith.close();
console.log(`Sent ${VISITORS} visitors:`, seen);
