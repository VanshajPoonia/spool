/*
 * Whether a program's page says it is over. A yearly program says so after every season, so an ending that
 * names this year or last year is only a note. No imports, so scripts/check-sources.mjs can read it too.
 */

// "Ended almost 2 years ago" is how Devfolio says it, whatever year stands above it.
const AGO = "ended (?:\\w+ )?\\d+ years? ago";
const OVER = new RegExp(`.{0,60}\\b(?:(?:has|have) (?:concluded|ended|been discontinued)|(?:is|was) discontinued|ended (?:\\w+ )?\\d+ months? ago|${AGO})\\b.{0,40}`, "gi");

/** The ending worth showing: one that means the program is over when there is one, else the end of a season. */
export function findEnding(text: string, year: number): { words: string; over: boolean } | null {
  // The year in a footer's copyright says nothing about the program.
  const found = [...text.replace(/(?:©|&copy;|copyright)\s*\d{4}/gi, " ").matchAll(OVER)].map(([words]) => ({
    words: words.trim(),
    over: new RegExp(`${AGO}|discontinued`, "i").test(words) || !new RegExp(`\\b(?:${year}|${year - 1})\\b`).test(words),
  }));
  return found.find((f) => f.over) ?? found[0] ?? null;
}
