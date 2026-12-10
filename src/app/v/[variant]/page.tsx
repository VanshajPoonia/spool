import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPage } from "@/components/landing/LandingPage";
import { isVariant, VARIANTS } from "@/lib/experiment-types";

// The proxy serves these at "/". A noindex here hid the home page from any crawler it took for a person.
export const metadata: Metadata = { alternates: { canonical: "/" } };

export function generateStaticParams() {
  return VARIANTS.map((variant) => ({ variant }));
}

export default async function Variant({ params }: PageProps<"/v/[variant]">) {
  const { variant } = await params;
  if (!isVariant(variant)) notFound();
  return <LandingPage variant={variant} />;
}
