// Reads a Flagsmith experiment's results through the Flagsmith CLI and applies the decision rule in docs/experiment.md.
// Usage: node scripts/readout.mjs --env <environment key> --experiment <id> [--refresh] [--since <ISO time>] [--json]
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    env: { type: "string" },
    experiment: { type: "string" },
    refresh: { type: "boolean", default: false },
    since: { type: "string" },
    json: { type: "boolean", default: false },
  },
});
if (!args.env || !args.experiment) throw new Error("Pass --env <environment key> and --experiment <id>.");

const MIN_PER_VERSION = 200;
const WIN = 0.9;
const LOSE = 0.1;
const TRADE_OFF = 0.8;
const DRAWS = 200_000;

const base = `api/v1/environments/${args.env}/experiments`;
const api = (path, method = "GET") => {
  const out = execFileSync("flagsmith", ["api", path, "-X", method], { encoding: "utf8" });
  return out.trim() ? JSON.parse(out) : null;
};

const experiment = api(`${base}/`).results.find((e) => String(e.id) === args.experiment);
if (!experiment) throw new Error(`No experiment ${args.experiment} in environment ${args.env}.`);

let results = api(`${base}/${args.experiment}/results/`).results;
if (args.refresh) {
  const asked = Date.now();
  api(`${base}/${args.experiment}/results/refresh/`, "POST");
  for (let i = 0; i < 40 && Date.parse(results.as_of) < asked - 5_000; i++) {
    await new Promise((r) => setTimeout(r, 5_000));
    results = api(`${base}/${args.experiment}/results/`).results;
  }
  if (Date.parse(results.as_of) < asked - 5_000) throw new Error("Flagsmith did not refresh the results within 200 seconds.");
}

// Seeded so the same results always give the same readout.
let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) + 0.5) / 2 ** 32;
const normal = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
// Marsaglia and Tsang. Shapes here are always 1 or more.
const gamma = (shape) => {
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do {
      x = normal();
      v = 1 + c * x;
    } while (v <= 0);
    v = v ** 3;
    if (Math.log(rand()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
};
const beta = (a, b) => {
  const x = gamma(a);
  return x / (x + gamma(b));
};
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

// Beta(1, 1) prior on each version's rate.
function compare(a, b) {
  const lifts = new Float64Array(DRAWS);
  const diffs = new Float64Array(DRAWS);
  let wins = 0;
  for (let i = 0; i < DRAWS; i++) {
    const pa = beta(1 + a.x, 1 + a.n - a.x);
    const pb = beta(1 + b.x, 1 + b.n - b.x);
    if (pb > pa) wins++;
    lifts[i] = pb / pa - 1;
    diffs[i] = pb - pa;
  }
  lifts.sort();
  diffs.sort();
  const ra = a.x / a.n;
  const rb = b.x / b.n;
  return {
    chanceToWin: wins / DRAWS,
    lift: ra > 0 ? rb / ra - 1 : null,
    liftInterval: [quantile(lifts, 0.025), quantile(lifts, 0.975)],
    diff: rb - ra,
    diffInterval: [quantile(diffs, 0.025), quantile(diffs, 0.975)],
  };
}

// Visitors per version to detect a 50% relative lift at 80% power, two-sided 5%, as in the plan's table.
function visitorsNeeded(rate) {
  if (rate <= 0) return null;
  const p2 = Math.min(rate * 1.5, 0.99);
  return Math.ceil((1.959964 + 0.841621) ** 2 * (rate * (1 - rate) + p2 * (1 - p2)) / (p2 - rate) ** 2);
}

const names = Object.fromEntries(experiment.metrics.map((m) => [m.metric, m.metric_name]));
const order = experiment.metrics.map((m) => m.metric);
const control = "control";
const metrics = results.payload.metrics
  .sort((m1, m2) => order.indexOf(m1.metric_id) - order.indexOf(m2.metric_id))
  .map((m) => {
    const treatment = Object.keys(m.variants).find((k) => k !== control);
    const a = { n: m.variants[control].n, x: m.variants[control].sum };
    const b = { n: m.variants[treatment].n, x: m.variants[treatment].sum };
    const fs = m.inference?.[treatment];
    return {
      name: names[m.metric_id] ?? String(m.metric_id),
      treatment,
      control: a,
      variant: b,
      ours: compare(a, b),
      flagsmith: fs ? { chanceToWin: fs.chance_to_win, lift: fs.lift, liftInterval: [fs.ci_low, fs.ci_high] } : null,
      conversions: m.conversions_timeseries.points,
    };
  });

const sumAfter = (points, key, since) =>
  points.filter((p) => Date.parse(p.bucket) >= since).reduce((s, p) => s + Object.values(p[key]).reduce((t, v) => t + v, 0), 0);
const since = args.since ? Date.parse(args.since) : null;
const sinceCounts =
  since === null
    ? null
    : {
        visitors: sumAfter(results.payload.exposures_timeseries.points, "new_identities", since),
        conversions: Object.fromEntries(metrics.map((m) => [m.name, sumAfter(m.conversions, "converted_identities", since)])),
      };

const [primary, ...secondary] = metrics;
const chance = (m) => m.flagsmith?.chanceToWin ?? m.ours.chanceToWin;
const smallest = Math.min(primary.control.n, primary.variant.n);
const pooled = (primary.control.x + primary.variant.x) / (primary.control.n + primary.variant.n);
const needed = visitorsNeeded(pooled);

const decision = [];
if (smallest < MIN_PER_VERSION) {
  decision.push(`Rule 1: under ${MIN_PER_VERSION} visitors per version (${primary.control.n} and ${primary.variant.n}). Underpowered, no winner is called.`);
  decision.push(
    needed
      ? `At the ${pct(pooled)} rate seen so far, about ${num(needed)} visitors per version would detect a 50% lift (80% power, two-sided 5%).`
      : "No conversions yet, so the visitors needed can't be estimated from this data.",
  );
} else if (chance(primary) >= WIN) {
  decision.push(`Rule 2: ${primary.treatment} wins ${primary.name} (chance to beat ${control} ${pct(chance(primary))}).`);
} else if (chance(primary) <= LOSE) {
  decision.push(`Rule 3: ${control} wins ${primary.name} (chance ${primary.treatment} beats it ${pct(chance(primary))}).`);
} else {
  decision.push(`Rule 4: inconclusive on ${primary.name} (chance ${primary.treatment} beats ${control} ${pct(chance(primary))}).`);
}
for (const m of secondary) {
  const worse = 1 - chance(m);
  decision.push(
    worse >= TRADE_OFF
      ? `Rule 5: ${m.treatment} looks worse on ${m.name} (${pct(worse)} chance). Report the trade-off, don't ship ${m.treatment} blindly.`
      : `Rule 5: no sign that ${m.treatment} hurts ${m.name} (${pct(worse)} chance it is worse, the bar is ${pct(TRADE_OFF)}).`,
  );
}

const readout = { experiment: { id: experiment.id, name: experiment.name, status: experiment.status }, asOf: results.as_of, metrics, since: args.since ?? null, sinceCounts, decision };

if (args.json) {
  console.log(JSON.stringify(readout, (k, v) => (k === "conversions" ? undefined : v), 2));
} else {
  console.log(`${experiment.name} (experiment ${experiment.id}, ${experiment.status})`);
  console.log(`Results as of ${results.as_of.replace("T", " ").slice(0, 16)} UTC\n`);
  for (const m of metrics) {
    const r = m.flagsmith ?? m.ours;
    console.log(`${m.name}${m === primary ? " (primary)" : " (secondary)"}`);
    console.log(`  ${control.padEnd(8)} ${String(m.control.x).padStart(4)} / ${String(m.control.n).padEnd(5)} ${pct(m.control.x / m.control.n)}`);
    console.log(`  ${m.treatment.padEnd(8)} ${String(m.variant.x).padStart(4)} / ${String(m.variant.n).padEnd(5)} ${pct(m.variant.x / m.variant.n)}`);
    console.log(`  difference ${pts(m.ours.diff)} (95% interval ${pts(m.ours.diffInterval[0])} to ${pts(m.ours.diffInterval[1])})`);
    if (r.lift !== null) console.log(`  lift ${signed(r.lift)} (95% interval ${signed(r.liftInterval[0])} to ${signed(r.liftInterval[1])})`);
    console.log(`  chance ${m.treatment} beats ${control}: ${pct(chance(m))} (${m.flagsmith ? "Flagsmith" : "Beta-binomial, Flagsmith has no inference yet"})\n`);
  }
  if (sinceCounts) {
    const c = Object.entries(sinceCounts.conversions).map(([k, v]) => `${v} ${k}`).join(", ");
    console.log(`Since ${args.since}: ${sinceCounts.visitors} new visitors, ${c}\n`);
  }
  console.log("Decision (rule written 26 Nov, applied once)");
  for (const line of decision) console.log(`  ${line}`);
}

function pct(v) {
  return `${(v * 100).toFixed(1)}%`;
}
function pts(v) {
  return `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)} pts`;
}
function signed(v) {
  return `${v >= 0 ? "+" : ""}${num(Math.round(v * 100))}%`;
}
function num(v) {
  return v.toLocaleString("en-US");
}
