export const VARIANTS = ["control", "demo"] as const;
export type Variant = (typeof VARIANTS)[number];

export function isVariant(v: string | undefined): v is Variant {
  return VARIANTS.includes(v as Variant);
}

// Link previews, crawlers and scripts never keep the cookie, so each fetch would count as a visitor who can't convert.
const AUTOMATED = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|embedly|slurp|ia_archiver|headless|lighthouse|curl|wget|python|httpx|go-http|node-fetch|axios|okhttp/i;

/** True for a person loading the page, false for bots, scripts and prefetches. */
export function isRealVisit(method: string, headers: { get(name: string): string | null }): boolean {
  if (method !== "GET") return false;
  const ua = headers.get("user-agent") ?? "";
  if (!ua || AUTOMATED.test(ua)) return false;
  const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""}`;
  return !/prefetch|prerender/i.test(purpose) && !headers.get("next-router-prefetch");
}
