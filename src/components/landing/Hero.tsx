"use client";

import Link from "next/link";
import { Fragment, useRef } from "react";
import { HoverArrow, StripLink } from "@/components/kit/Kit";
import type { Variant } from "@/lib/experiment-types";
import { contributorDates, dateLine, type ProgramDates } from "@/lib/program-dates";
import { useNow } from "@/lib/time";
import { UsernameForm } from "@/components/moves/UsernameForm";
import { useSectionFace } from "./mood";
import { SampleWindow } from "./SampleWindow";
import s from "./hero.module.css";

const HEADLINE = "The open source manager that knows whose move it is.";

/* The next date a contributor can act on, from GSoC and LFX Mentorship, counted from today. */
function NextDate({ dates }: { dates: ProgramDates }) {
  const now = useNow();
  const next = contributorDates(dates, now ?? Date.parse(dates.at))[0];
  if (!next) return null;
  return (
    <a href="#programs" className={s.next}>
      <span className={s.nextLabel}>Next date</span>
      <span className={s.nextText}>{dateLine(next, now)}</span>
      <HoverArrow />
    </a>
  );
}

export function Hero({ dates, variant }: { dates: ProgramDates; variant: Variant }) {
  const ref = useRef<HTMLElement>(null);
  useSectionFace(ref, null);

  return (
    <section ref={ref} className={s.hero} aria-labelledby="hero-title">
      {/* each word rises out of a blur in turn; screen readers get the sentence whole */}
      <h1 id="hero-title" className={s.title}>
        <span className="sr-only">{HEADLINE}</span>
        <span aria-hidden="true">
          {HEADLINE.split(" ").map((w, i) => (
            <Fragment key={i}>
              <span className={s.word} style={{ "--i": i } as React.CSSProperties}>
                {w}
              </span>{" "}
            </Fragment>
          ))}
        </span>
      </h1>

      <div className={s.sub}>
        <div className={s.copy}>
          <p className={s.offer}>
            Track your PRs, issues, review requests and mentions across GitHub in one bay, sorted by who owes the next reply.
          </p>
          <div className={s.moves}>
            <UsernameForm />
          </div>
          <div id="hero-actions" className={s.actions}>
            {variant === "demo" ? (
              <>
                <StripLink href="/board?demo=1" variant="quiet">
                  Open the sample board
                </StripLink>
                <StripLink href="#connect" variant="quiet">
                  Connect GitHub
                </StripLink>
              </>
            ) : (
              <>
                <StripLink href="#connect" variant="quiet">
                  Connect GitHub
                </StripLink>
                <StripLink href="/board?demo=1" variant="quiet">
                  Open the sample board
                </StripLink>
              </>
            )}
          </div>
          <p className={s.guest}>
            No token? <Link href="/board/discover">Browse as a guest</Link>: Find, your plan, GSoC and programs work without one.
          </p>
        </div>
        <NextDate dates={dates} />
      </div>

      <div className={s.stage}>
        <SampleWindow />
      </div>
    </section>
  );
}
