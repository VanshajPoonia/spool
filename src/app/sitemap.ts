import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

// The board's pages show what is saved in each visitor's browser, so they stay out.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/moves`, changeFrequency: "monthly", priority: 0.8 },
  ];
}
