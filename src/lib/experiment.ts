import "server-only";
import { Flagsmith } from "@flagsmith/nodejs";
import type { Variant } from "./experiment-types";

export const HERO_FLAG = "hero_lead";
export const VISITOR_COOKIE = "spool_vid";
export const VARIANT_COOKIE = "spool_hero";
export { isVariant, VARIANTS, type Variant } from "./experiment-types";
export const EVENTS = ["board_opened", "token_connected"] as const;
export type ExperimentEvent = (typeof EVENTS)[number];

let client: Flagsmith | undefined;

function flagsmith() {
  const environmentKey = process.env.FLAGSMITH_SERVER_KEY;
  if (!environmentKey) return null;
  client ??= new Flagsmith({ environmentKey, enableEvents: true });
  return client;
}

/** Reading the flag for an identity is what records the exposure. Null means Flagsmith could not be reached. */
export async function assignVariant(visitorId: string): Promise<Variant | null> {
  const fs = flagsmith();
  if (!fs) return null;
  try {
    const flag = await fs.getExperimentFlag(HERO_FLAG, visitorId);
    await fs.flushEvents();
    return flag.value === "demo" ? "demo" : "control";
  } catch (err) {
    console.error("Flagsmith assignment failed", err);
    return null;
  }
}

export async function trackEvent(event: ExperimentEvent, visitorId: string) {
  const fs = flagsmith();
  if (!fs) return;
  fs.trackEvent(event, { identifier: visitorId });
  await fs.flushEvents();
}
