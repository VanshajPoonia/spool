/*
 * The languages and topics Spool's own server will search GitHub for. The pickers read the same lists,
 * so a chip can't offer something the server refuses.
 */
const LANGUAGE_LIST = ["rust", "typescript", "python", "go", "javascript", "zig", "kotlin", "swift", "c", "c++", "cpp", "java", "ruby", "elixir", "php", "dart", "scala", "haskell", "ocaml"];
export const LANDING_TOPICS = ["typescript", "rust", "python", "go", "cli", "ai", "devtools", "database", "react", "wasm"];
export const SUGGESTED_TOPICS = ["typescript", "rust", "python", "javascript", "java", "c++", "go", "cli", "devtools", "ai", "database", "react", "wasm", "kubernetes", "compilers", "security", "accessibility", "observability"];
/** What a first visit is asked about, the ones most people know first. */
export const FIRST_LANGUAGES = ["python", "javascript", "typescript", "java", "c++", "go", "rust", "c", "php", "ruby", "kotlin", "swift"];

export const LANGUAGES: ReadonlySet<string> = new Set(LANGUAGE_LIST);
export const SERVER_TOPICS: ReadonlySet<string> = new Set([...LANGUAGE_LIST, ...LANDING_TOPICS, ...SUGGESTED_TOPICS]);

export const isLanguage = (t: string) => LANGUAGES.has(t.toLowerCase());

/** The languages good first issues are searched in. The newest three picks, so the last one always counts. */
export function askedLanguages(interests: string[]) {
  const known = interests.filter(isLanguage);
  return (known.length ? known.slice(-3) : ["javascript", "python"]).sort();
}

export function topicQualifier(topic: string) {
  const t = topic.toLowerCase().trim();
  return isLanguage(t) ? `language:${t}` : `topic:${t}`;
}

/** The known names in a comma list from a URL: lowercased, no repeats, sorted, `max` at most. */
export function pickKnown(raw: string | null, known: ReadonlySet<string>, max: number) {
  const asked = (raw ?? "").split(",").map((t) => t.trim().toLowerCase());
  return [...new Set(asked.filter((t) => known.has(t)))].slice(0, max).sort();
}
