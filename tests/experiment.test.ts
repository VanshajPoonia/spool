import assert from "node:assert/strict";
import { test } from "node:test";
import { isRealVisit, isVisitorId } from "../src/lib/experiment-types";

const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const headers = (h: Record<string, string>) => new Headers(h);

test("a browser loading the page is a visit", () => {
  assert.equal(isRealVisit("GET", headers({ "user-agent": CHROME })), true);
  assert.equal(isRealVisit("GET", headers({ "user-agent": IPHONE })), true);
});

test("link previews, crawlers and scripts are not visits", () => {
  for (const ua of [
    "Twitterbot/1.0",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "WhatsApp/2.23.20.0",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Google-InspectionTool/1.0;)",
    "Mozilla/5.0 (compatible; GoogleOther)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
    "curl/8.7.1",
    "python-requests/2.32.3",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "",
  ]) {
    assert.equal(isRealVisit("GET", headers({ "user-agent": ua })), false, ua);
  }
});

test("prefetches and non-GET requests are not visits", () => {
  assert.equal(isRealVisit("HEAD", headers({ "user-agent": CHROME })), false);
  assert.equal(isRealVisit("GET", headers({ "user-agent": CHROME, purpose: "prefetch" })), false);
  assert.equal(isRealVisit("GET", headers({ "user-agent": CHROME, "sec-purpose": "prefetch;prerender" })), false);
  assert.equal(isRealVisit("GET", headers({ "user-agent": CHROME, "next-router-prefetch": "1" })), false);
});

test("only a random UUID counts as a visitor ID", () => {
  assert.equal(isVisitorId("3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b"), true);
  for (const bad of [undefined, "", "abc", "sim-1", "x".repeat(5000), "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b\nx"]) {
    assert.equal(isVisitorId(bad), false);
  }
});
