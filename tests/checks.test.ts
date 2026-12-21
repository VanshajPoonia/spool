import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNotes, type RawContext } from "../src/lib/checks";

// GitHub answers null for each check run a fine-grained token can't read on a private repo.
test("checks the token can't read are skipped", () => {
  const contexts: (RawContext | null)[] = [null, { __typename: "StatusContext", context: "ci/build", state: "FAILURE", targetUrl: null }];
  assert.deepEqual(checkNotes(contexts), [{ name: "ci/build", state: "fail", url: null }]);
});
