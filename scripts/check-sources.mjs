/*
 * Reads what Spool shows from outside and fails when a source has moved on. It only reads and prints.
 * node scripts/check-sources.mjs [site]   Needs Node 24, which runs the .ts rules as they are.
 */
import { CATALOG } from "../src/lib/catalog.ts";
import { findEnding } from "../src/lib/ended.ts";
import { feedPosts, parseLfxTimeline } from "../src/lib/feeds.ts";
import { GSOC_PHASES } from "../src/lib/gsoc-phases.ts";

const SITE = process.argv[2] ?? "https://spool.vanshajpoonia.com";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36";
// Without a language Google answers in a random one, and "has concluded" is only looked for in English.
const read = (url) => fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" }, signal: AbortSignal.timeout(25_000) });
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

const failed = [];
let passed = 0;
// One retry after a pause, so a single dropped request isn't an alarm.
async function check(name, run) {
  for (const last of [false, true]) {
    try {
      const note = await run();
      passed++;
      return console.log(`ok    ${name}${note ? `: ${note}` : ""}`);
    } catch (e) {
      if (!last) await wait(10);
      else {
        failed.push(name);
        console.log(`FAIL  ${name}: ${e.message}`);
        // Nothing has answered at all, so it is this computer that is offline.
        if (!passed && failed.length === 3) {
          console.log("\nThe first three sources all failed. Stopped here, because this computer looks offline.");
          process.exit(1);
        }
      }
    }
  }
}
const must = (ok, message) => {
  if (!ok) throw new Error(message);
};
const json = async (url) => {
  const res = await read(url);
  must(res.ok, `${url} answered ${res.status}`);
  return res.json();
};
const text = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const site = (url) => new URL(url).hostname.split(".").slice(-2).join(".");
// Wider than the rule in young.ts on purpose: this one only asks a person to look.
const LOOK = /(?<![a-z])(?:hentai|porn\w*|nsfw|sex|sexy|nudes?|nudify|erotic|onlyfans|waifu|rule ?34|adult)(?![a-z])|成人|色情/i;

await check("GSoC program", async () => {
  const all = await json("https://summerofcode.withgoogle.com/api/program/");
  const now = all.sort((a, b) => Number(b.slug) - Number(a.slug))[0];
  must(now, "no programs in the answer");
  must(GSOC_PHASES[now.phase], `unknown phase "${now.phase}". Add it to src/lib/gsoc-phases.ts`);
  const names = now.milestones.map((m) => m.name);
  for (const n of ["org_application_start", "org_announce_public", "contributor_proposals_open", "proposal_deadline", "program_end"]) must(names.includes(n), `no ${n} date`);
  const out = now.milestones.find((m) => m.name === "org_announce_public").datetime;
  const orgs = await json(`https://summerofcode.withgoogle.com/api/program/${now.slug}/organizations/`);
  must(orgs.length || Date.now() < Date.parse(out) + 2 * 86400000, `no organisations for ${now.slug} two days after ${out.slice(0, 10)}`);
  return `${now.slug}, ${now.phase}, ${orgs.length} organisations`;
});

await check("LFX Mentorship dates", async () => {
  const y = new Date().getFullYear();
  const pages = [y, y + 1].flatMap((year) => ["01-Mar-May", "02-Jun-Aug", "03-Sep-Nov"].map((t) => `${year}/${t}`));
  const found = [];
  for (const p of pages) {
    const res = await read(`https://raw.githubusercontent.com/cncf/mentoring/main/programs/lfx-mentorship/${p}/README.md`);
    if (res.ok && parseLfxTimeline(await res.text()).some((m) => m.name === "apply")) found.push(p);
  }
  must(found.length, "no term page has readable application dates");
  return found.join(", ");
});

await check("Y Combinator deadline", async () => {
  const html = (await (await read("https://www.ycombinator.com/apply")).text()).replace(/&quot;/g, '"');
  const [batch, deadline] = ["batch_name_long", "deadline"].map((k) => html.match(new RegExp(`"${k}":"([^"]+)"`))?.[1]);
  must(batch && deadline, "the batch or the deadline is missing from the page");
  return `${batch}, ${deadline}`;
});

await check("Program news", async () => {
  const xml = await (await read("https://opensource.googleblog.com/feeds/posts/default")).text();
  must(feedPosts(xml).length, "Google's Open Source blog feed has no posts");
});

for (const p of CATALOG)
  for (const url of [p.url, p.extra?.url].filter(Boolean))
    await check(`${p.name} ${url}`, async () => {
      const res = await read(url);
      // A bot check isn't a dead link. Say so and leave it to a person.
      if ([401, 403, 429].includes(res.status)) return `not checked, the site answered ${res.status}`;
      must(res.ok, `dead link, ${res.status}`);
      must(site(res.url) === site(url), `the link now lands on ${res.url}`);
      const end = findEnding(text(await res.text()), new Date().getFullYear());
      must(!end?.over, `the page says "${end?.words}"`);
      return end ? `a season ended, "${end.words}"` : undefined;
    });

await check("Front page repos", async () => {
  const d = await json(`${SITE}/api/discover?topics=cli,typescript`);
  must(d.live && d.repos.length, "Spool's own search came back empty");
  const odd = d.repos.filter((r) => LOOK.test([r.full, r.description, ...r.topics].join(" ").replace(/[_/-]/g, " ")));
  must(!odd.length, `look at ${odd.map((r) => r.full).join(", ")}`);
  const big = d.repos.filter((r) => r.stars > 5000);
  must(!big.length, `not small: ${big.map((r) => `${r.full} ${r.stars}`).join(", ")}`);
  return `${d.repos.length} repos`;
});

await check("Good first issues", async () => {
  const d = await json(`${SITE}/api/first-issues?langs=javascript,python`);
  must(d.live && d.issues.length >= 5, `only ${d.issues?.length} issues, live ${d.live}`);
  return `${d.issues.length} issues`;
});

console.log(failed.length ? `\n${failed.length} failed: ${failed.join("; ")}` : "\nAll sources read as expected.");
process.exitCode = failed.length ? 1 : 0;
