import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CLASSIC_TOKEN_URL, FINE_GRAINED_TOKEN_URL } from "../src/lib/token";

// `repo` can write to every repo you can. Spool only reads, so no page may ask for it.
test("nothing tells people to tick repo", () => {
  for (const f of [
    "src/components/landing/SignOn.tsx",
    "src/components/app/SettingsView.tsx",
    "src/components/kit/TokenHelp.tsx",
    "README.md",
    "docs/launch/dev-post.md",
  ])
    assert.doesNotMatch(readFileSync(f, "utf8"), /\b(tick|add)\s+(<code>|`)(repo|public_repo)\b/i, f);
});

test("the token links ask for read access only", () => {
  const asked = new URL(FINE_GRAINED_TOKEN_URL).searchParams;
  for (const [key, value] of asked) if (!["name", "description", "expires_in"].includes(key)) assert.equal(value, "read", key);
  assert.ok(asked.get("name")!.length <= 40);
  assert.equal(new URL(CLASSIC_TOKEN_URL).searchParams.has("scopes"), false);
});
