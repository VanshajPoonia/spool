import type { Metadata } from "next";
import { MovesView } from "@/components/moves/MovesView";

const TITLE = "Your next three moves on GitHub · Spool";
const DESCRIPTION = "Type a GitHub username and see the three open pull requests that need you next. No token and no account.";

// Setting openGraph here replaces the layout's, so the site's share image is named again.
const IMAGE = "/opengraph-image";

// The username lives after the # in the address, which browsers never send to a server.
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/moves" },
  openGraph: { type: "website", siteName: "Spool", title: TITLE, description: DESCRIPTION, url: "/moves", images: IMAGE },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: IMAGE },
};

export default function MovesPage() {
  return <MovesView />;
}
