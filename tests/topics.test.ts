import assert from "node:assert/strict";
import { test } from "node:test";
import { isLanguage, topicQualifier } from "../src/lib/topics";

test("languages are searched by language and the rest by topic", () => {
  assert.equal(topicQualifier("C++"), "language:c++");
  for (const lang of ["cpp", "php", "ocaml"]) assert.ok(isLanguage(lang), lang);
  assert.equal(topicQualifier("llm"), "topic:llm");
});
