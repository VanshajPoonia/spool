import { Anatomy } from "@/components/landing/Anatomy";
import { Approach } from "@/components/landing/Approach";
import { Chapter } from "@/components/landing/Chapter";
import { Footer } from "@/components/landing/Footer";
import { Gsoc } from "@/components/landing/Gsoc";
import { Hero } from "@/components/landing/Hero";
import { Inbound } from "@/components/landing/Inbound";
import { MoodProvider } from "@/components/landing/mood";
import { Phone } from "@/components/landing/Phone";
import { Pickup } from "@/components/landing/Pickup";
import { Principles } from "@/components/landing/Principles";
import { Programs } from "@/components/landing/Programs";
import { SignOn } from "@/components/landing/SignOn";
import { Shine } from "@/components/landing/Shine";
import { SiteNav } from "@/components/landing/SiteNav";
import { SmoothScroll } from "@/components/landing/SmoothScroll";
import { Stalled } from "@/components/landing/Stalled";
import { StructuredData } from "@/components/landing/StructuredData";
import { Tour } from "@/components/landing/Tour";
import { programDates } from "@/lib/program-dates";
import { discover, getPrograms } from "@/lib/programs";
import type { Variant } from "@/lib/experiment-types";

export async function LandingPage({ variant }: { variant: Variant }) {
  const [programs, repos] = await Promise.all([getPrograms(), discover(["cli", "typescript"])]);
  const dates = programDates(programs);

  return (
    <MoodProvider>
      <StructuredData />
      <SmoothScroll />
      <Shine />
      <SiteNav variant={variant} />
      <main>
        <Hero dates={dates} variant={variant} />
        <Principles />
        <Tour />
        <Anatomy />
        <Approach />
        <Stalled />
        <Pickup />
        <Chapter
          id="beyond"
          title="Beyond your threads."
          rest="Fresh repos in the topics you follow, the deadlines open source plans around, and Google Summer of Code, stop by stop. Read live from their sources."
        >
          <Inbound initial={repos} />
          <Programs data={programs} dates={dates} />
          <Gsoc data={programs.gsoc} fetchedAt={programs.fetchedAt} />
        </Chapter>
        <Phone />
        <SignOn />
      </main>
      <Footer dates={dates} />
    </MoodProvider>
  );
}
