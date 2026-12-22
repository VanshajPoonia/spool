import { orgList } from "./gsoc";
import type { Programs } from "./programs";

/** How long a failed answer from an outside source is kept, so it is asked again after 5 minutes and not an hour. */
export const SOON = { stale: 300, revalidate: 300, expire: 3600 };

/** Only the dates count. Product Hunt refuses scripts, and counting it would rebuild the front page every 5 minutes for ever. */
export const programsAnswered = ({ gsoc, yc, lfx }: Pick<Programs, "gsoc" | "yc" | "lfx">) => !!gsoc && orgList(gsoc) !== "failed" && !!yc && lfx.length > 0;
