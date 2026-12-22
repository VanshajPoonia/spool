/** What a list says when Spool answered and GitHub's search didn't. */
export const NO_SEARCH = "GitHub isn't answering searches right now. Try again in a minute.";
const NOT_NOW = "Spool couldn't get this just now. Try again in a minute.";

/* Spool's own routes. A page of HTML or a 500 becomes one plain sentence. */
export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const orAbort = (words: string) => (e: unknown) => {
    throw (e as Error).name === "AbortError" ? e : new Error(words);
  };
  const res = await fetch(url, { signal }).catch(orAbort("Couldn't reach Spool. Check your connection and try again."));
  if (!res.ok) throw new Error(NOT_NOW);
  return (await res.json().catch(orAbort(NOT_NOW))) as T;
}

/* A list from GitHub's search. `live` is false when GitHub refused, and an empty list would then be a lie. */
export async function getLive<T extends { live: boolean }>(url: string, signal?: AbortSignal): Promise<T> {
  const list = await getJson<T>(url, signal);
  if (!list.live) throw new Error(NO_SEARCH);
  return list;
}
