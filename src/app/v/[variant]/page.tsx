import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPage } from "@/components/landing/LandingPage";
import { isVariant, VARIANTS } from "@/lib/experiment-types";

// The proxy serves these at "/", so search engines only need the home page.
export const metadata: Metadata = { robots: { index: false } };

export function generateStaticParams() {
  return VARIANTS.map((variant) => ({ variant }));
}

export default async function Variant({ params }: PageProps<"/v/[variant]">) {
  const { variant } = await params;
  if (!isVariant(variant)) notFound();
  return <LandingPage variant={variant} />;
}
