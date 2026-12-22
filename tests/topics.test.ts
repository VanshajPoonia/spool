import assert from "node:assert/strict";
import { test } from "node:test";
import { readSettings } from "../src/lib/store";
import { askedLanguages, FIRST_LANGUAGES, isLanguage, LANDING_TOPICS, LANGUAGES, pickKnown, SERVER_TOPICS, SUGGESTED_TOPICS, topicQualifier } from "../src/lib/topics";

test("languages are searched by language and the rest by topic", () => {
  assert.equal(topicQualifier("C++"), "language:c++");
  for (const lang of ["cpp", "php", "ocaml"]) assert.ok(isLanguage(lang), lang);
  assert.equal(topicQualifier("llm"), "topic:llm");
});

test("everything the app offers or defaults to is searched", () => {
  for (const t of [...LANDING_TOPICS, ...SUGGESTED_TOPICS, "typescript", "rust", "cli", "devtools"]) assert.deepEqual(pickKnown(t, SERVER_TOPICS, 4), [t]);
  for (const l of LANGUAGES) assert.deepEqual(pickKnown(l, LANGUAGES, 3), [l]);
  assert.deepEqual(pickKnown("typescript,python", LANGUAGES, 3), ["python", "typescript"]);
});

test("a first visit starts with no interests, and every language it is asked about is searched", () => {
  assert.deepEqual(readSettings().interests, []);
  assert.equal(new Set(FIRST_LANGUAGES).size, 12);
  for (const l of FIRST_LANGUAGES) assert.deepEqual(pickKnown(l, LANGUAGES, 3), [l]);
  for (const l of ["java", "javascript", "c++"]) assert.ok(SUGGESTED_TOPICS.includes(l), l);
});

test("names off the list are dropped", () => {
  for (const raw of ["a1,a2,cobol,rust stars:>1", null, "constructor,__proto__"]) assert.deepEqual(pickKnown(raw, SERVER_TOPICS, 4), [], String(raw));
  assert.deepEqual(pickKnown(" Rust ,rust,CLI,nope,go,ai,react", SERVER_TOPICS, 4), ["ai", "cli", "go", "rust"]);
});

test("c++ survives the trip through a URL", () => {
  const url = new URL(`https://spool.test/api/first-issues?langs=${encodeURIComponent("c++")}`);
  assert.deepEqual(pickKnown(url.searchParams.get("langs"), LANGUAGES, 3), ["c++"]);
});

test("the list stays short", () => {
  assert.ok(SERVER_TOPICS.size <= 40);
});

test("issues are searched in the newest three languages, and in two common ones before a pick", () => {
  assert.deepEqual(askedLanguages(["rust", "go", "cli", "java", "python"]), ["go", "java", "python"]);
  assert.deepEqual([askedLanguages([]), askedLanguages(["cli"])], [["javascript", "python"], ["javascript", "python"]]);
});
