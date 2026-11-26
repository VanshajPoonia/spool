export const VARIANTS = ["control", "demo"] as const;
export type Variant = (typeof VARIANTS)[number];

export function isVariant(v: string | undefined): v is Variant {
  return VARIANTS.includes(v as Variant);
}
