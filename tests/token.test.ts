import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { accessNote, CLASSIC_TOKEN_URL, FINE_GRAINED_TOKEN_URL, writeScopes } from "../src/lib/token";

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

test("only scopes that read are left without a warning", () => {
  assert.deepEqual(writeScopes(["repo", "read:org", "user:email", "workflow"]), ["repo", "workflow"]);
  for (const scope of ["public_repo", "gist", "write:packages", "admin:org", "delete_repo", "new_scope"]) assert.deepEqual(writeScopes([scope]), [scope]);
  for (const scopes of [[], ["read:user"], ["read:org"]]) assert.deepEqual(writeScopes(scopes), []);
});

// GitHub lists no scopes for a fine-grained token, which says nothing about what it can reach.
test("the saved token's access is described by its kind", () => {
  assert.doesNotMatch(accessNote("github_pat_x", []), /public/);
  assert.equal(accessNote("ghp_x", []), "no scopes (public data only)");
  assert.equal(accessNote("ghp_x", ["repo"]), "scopes: repo");
});
