/* What to ask for on GitHub, and how to read back what a saved token can do. */

export const CLASSIC_TOKEN_URL = "https://github.com/settings/tokens/new?description=Spool%20board%20(no%20scopes)";
export const FINE_GRAINED_TOKEN_URL =
  "https://github.com/settings/personal-access-tokens/new?name=Spool%20board&description=Lets%20Spool%20read%20your%20threads&expires_in=90&contents=read&discussions=read&issues=read&pull_requests=read&statuses=read";

/** GitHub lists a classic token's scopes on every answer. For a fine-grained token it lists nothing. */
const isFineGrained = (token: string) => token.startsWith("github_pat_");

/** Scopes that do more than read. Anything unknown counts, so a new GitHub scope warns until it's checked. */
export const writeScopes = (scopes: string[]) => scopes.filter((s) => !s.startsWith("read:") && s !== "user:email");

export function accessNote(token: string, scopes: string[]) {
  if (isFineGrained(token)) return "fine-grained, with the permissions you set on GitHub";
  return scopes.length ? `scopes: ${scopes.join(", ")}` : "no scopes (public data only)";
}
