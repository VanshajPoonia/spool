/** The open row, or the last one, with the order of the rows when it was last among them. */
export type Place = { id: string | null; was: string[] };

/** Where that place is among the rows on screen. A filter or a folded group can hide the row, and then its neighbour stands in. */
export function nearestRow({ id, was }: Place, drawn: string[]): string | null {
  if (id && drawn.includes(id)) return id;
  const at = was.indexOf(id ?? "");
  if (at >= 0) {
    for (let far = 1; far < was.length; far++) {
      const near = [was[at + far], was[at - far]].find((x) => drawn.includes(x));
      if (near) return near;
    }
  }
  return drawn[0] ?? null;
}

/** The next row on screen, down with 1 and up with -1. At either end it stays where it is. */
export function nextRow(place: Place, drawn: string[], by: 1 | -1): string | null {
  const { id, was } = place;
  const here = drawn.indexOf(id ?? "");
  if (here >= 0) return drawn[here + by] ?? id;
  const at = was.indexOf(id ?? "");
  const side = by > 0 ? was.slice(at + 1) : was.slice(0, Math.max(0, at)).reverse();
  return side.find((x) => drawn.includes(x)) ?? nearestRow(place, drawn);
}
