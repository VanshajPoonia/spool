/* What to ask for on GitHub, and how to read back what a saved token can do. */

export const CLASSIC_TOKEN_URL = "https://github.com/settings/tokens/new?description=Spool%20board%20(no%20scopes)";
export const FINE_GRAINED_TOKEN_URL =
  "https://github.com/settings/personal-access-tokens/new?name=Spool%20board&description=Lets%20Spool%20read%20your%20threads&expires_in=90&contents=read&discussions=read&issues=read&pull_requests=read&statuses=read";
