import type { Metadata } from "next";
import { SettingsView } from "@/components/app/SettingsView";

export const metadata: Metadata = {
  title: "Settings · Spool",
  description: "Your token, interests, deadlines and local data.",
};

export default function SettingsPage() {
  return <SettingsView />;
}
