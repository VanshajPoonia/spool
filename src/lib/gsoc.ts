import type { Gsoc } from "./programs";

/**
 * The newest year with organisations in its list. Google opens a year months before it names them, so an empty
 * list means look one year back. A list that failed is null, and no older year may stand in for it.
 */
export async function newestList<T>(years: string[], load: (year: string) => Promise<T[] | null>): Promise<{ year: string; orgs: T[] } | null> {
  for (const year of years) {
    const orgs = await load(year);
    if (!orgs) return null;
    if (orgs.length) return { year, orgs };
  }
  return null;
}

/** "out": the latest year has its list. "earlier": it's still empty, so orgs come from orgYear. "failed": no list loaded. */
export function orgList(g: Pick<Gsoc, "year" | "orgYear">): "out" | "earlier" | "failed" {
  if (!g.orgYear) return "failed";
  return g.orgYear === g.year ? "out" : "earlier";
}
