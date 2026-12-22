import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchDiscovery, fetchTopicPublic } from "../src/lib/github";
import { isAdult } from "../src/lib/young";

const repo = (full: string, description = "", topics: string[] = []) => ({ full, description, topics });

test("adult apps stay out, and tools that find or block them stay in", () => {
  const keep = [
    repo("a/nsfw-detector", "Detect NSFW images in the browser"),
    repo("a/safe", "Content moderation API: blocks porn, hate and spam"),
    repo("a/x", "Filter adult content on your home network"),
    repo("a/dns", "DNS blocklist for ads, malware and adult content"),
    repo("a/income", "Predict income with the UCI Adult dataset"),
    repo("sussex/essex", "University of Sussex"),
    repo("a/node", "Needs Node 18+ and React 18+"),
    repo("a/k", "Set API_KEY=sk-xxx"),
    repo("a/bio", "Sex and age columns in cohort data"),
    repo("a/sextant", "Celestial navigation"),
    repo("a/cheat", "AI interview cheat sheet"),
    repo("a/img", "Image model with an NSFW filter", ["nsfw-classifier"]),
    repo("a/n", "Non-NSFW image dataset"),
    repo("a/dressing", "Undress code smells"),
    repo("a/pornhub-blocker", "Blocks distracting sites"),
    repo("ruangngobrol/stock-porn", "Stock-Porn: Because numbers are sexy and fun to watch", ["finance", "stocks"]),
    repo("a/hentaigana", "Unicode names for old Japanese kana"),
    repo("a/prefilter", "Prefilter NSFW uploads"),
  ];
  const hide = [
    repo("a/Hentai-Park"),
    repo("a/b", "Cross-platform adult content client"),
    repo("a/b", "跨平台成人内容聚合客户端"),
    repo("a/b", "", ["rule34"]),
    repo("a/b", "NSFW image generator"),
    repo("a/b", "OnlyFans downloader"),
    repo("a/porn_dl"),
    repo("a/b", "Hentai reader with a tag filter"),
    repo("DXlaboratory/HentaiPark-Sources-CN", "HentaiPark 第三方站点仓库"),
    repo("arkanapatrick/AI-Waifu-Generator", "Create an anime girlfriend who chats", ["chatbot", "myhentai2read"]),
    repo("a/b", "Unfiltered NSFW chat"),
    repo("a/b", "Runs un-moderated, NSFW models"),
  ];
  assert.deepEqual(keep.filter(isAdult), []);
  assert.deepEqual(hide.filter((r) => !isAdult(r)), []);
});

test("a visitor's own search asks for small repos and hides adult ones", async () => {
  let asked = "";
  const item = (full_name: string, topics: string[]) => ({ full_name, description: null, stargazers_count: 90, language: "Rust", created_at: "2026-11-01T00:00:00Z", html_url: "u", topics });
  globalThis.fetch = async (url) => {
    asked = decodeURIComponent(String(url));
    return Response.json({ items: [item("a/park", ["rule34"]), item("a/tool", ["cli"])] });
  };
  assert.deepEqual((await fetchTopicPublic("graphics")).map((r) => r.full), ["a/tool"]);
  assert.match(asked, /stars:26\.\.2999 /);
});

test("so does the search with a token", async () => {
  const asked: string[] = [];
  const node = (nameWithOwner: string, topic: string) => ({ nameWithOwner, description: null, url: "u", stargazerCount: 90, createdAt: "", primaryLanguage: null, repositoryTopics: { nodes: [{ topic: { name: topic } }] } });
  globalThis.fetch = async (_url, init) => {
    const { variables } = JSON.parse(String(init?.body)) as { variables: Record<string, string> };
    asked.push(...Object.values(variables));
    return Response.json({ data: { r0: { nodes: [node("a/park", "futanari"), node("a/tool", "cli")] } } });
  };
  assert.deepEqual((await fetchDiscovery("t", ["cli"])).map((r) => r.nameWithOwner), ["a/tool"]);
  assert.match(asked.find((q) => q.includes("topic:cli")) ?? "", /stars:26\.\.2999 .*sort:stars-desc/);
});
