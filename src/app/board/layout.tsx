import type { Metadata } from "next";
import { AppShell } from "@/components/app/AppShell";

export const metadata: Metadata = {
  title: "Board · Spool",
  description: "Your open threads on GitHub, sorted by whose move it is.",
};

export default function BoardLayout({ children }: LayoutProps<"/board">) {
  return <AppShell>{children}</AppShell>;
}
