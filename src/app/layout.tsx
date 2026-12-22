import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { PrefsBoot } from "@/components/PrefsBoot";
import { SITE } from "@/lib/site";
import "./globals.css";

// Inter carries every word; its optical-size axis gives headlines the tighter display cut.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  axes: ["opsz"],
  display: "swap",
});

// Small captions, IDs, counts and times.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const TITLE = "Spool: the open source manager that knows whose move it is";
const DESCRIPTION =
  "Spool puts every PR, issue, review request and mention you have open on GitHub in one bay, sorted by who owes the next reply. Plus GSoC, YC and launch dates.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "Spool", title: TITLE, description: DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: "#08090a",
};

// Sets the shift before first paint so a light-shift reader never sees the console flash dark.
const THEME_BOOT = `try{var p=JSON.parse(localStorage.getItem("spool:prefs")||"{}");if(p.theme==="light")document.documentElement.dataset.theme="light"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>
        <PrefsBoot />
        {children}
      </body>
    </html>
  );
}
