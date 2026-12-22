"use client";

import { ReactNode, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { Bay, Strip, type StripState } from "@/components/kit/Strip";
import { PrintText } from "@/components/print/PrintText";
import { FACES } from "@/lib/faces";
import type { Programs as ProgramsData } from "@/lib/programs";
import { fmtDate, useNow } from "@/lib/time";
import { contributorDates, daysUntil, gsocNext, gsocPhase, type ProgramDates, ycClosed, ycDeadline } from "@/lib/program-dates";
import { LiveTag } from "./LiveTag";
import { useSectionFace } from "./mood";
import { SectionHead } from "./SectionHead";
import sec from "./section.module.css";
import s from "./programs.module.css";

type Entry = {
  id: string;
  code: string;
  program: string;
  href: string;
  event: string;
  days: number | null;
  date: string;
  detail: ReactNode;
};

/* The closer the date, the louder the holder's tab. */
function stateFor(days: number | null): StripState {
  if (days === null) return "idle";
  if (days <= 7) return "stalled";
  if (days <= 30) return "you";
  return "them";
}

function DaysBox({ days }: { days: number | null }) {
  const v = days === null ? "--" : String(Math.max(0, days));
  return (
    <span className={s.days}>
      <PrintText key={v.length} value={v} length={v.length} introOnView label={days === null ? "Date not set" : `${v} days`} />
      <span>{days === 1 ? "day" : "days"}</span>
    </span>
  );
}

export function Programs({ data, dates }: { data: ProgramsData; dates: ProgramDates }) {
  const ref = useRef<HTMLElement>(null);
  const now = useNow();
  useSectionFace(ref, FACES.stars);

  const g = data.gsoc;
  const next = g && now ? gsocNext(g, now) : null;
  const yc = data.yc;
  const ycDay = yc && now ? ycDeadline(yc, now) : null;
  const closed = !!yc && ycClosed(yc, now);
  const lfx = contributorDates(dates, now ?? Date.parse(dates.at)).find((x) => x.program === "LFX Mentorship");
  const [feed, setFeed] = useState<"programs" | "launches">("programs");
  const items =
    feed === "programs"
      ? data.news.slice(0, 3).map((n) => ({ url: n.url, title: n.title, sub: n.source, published: n.published }))
      : [...data.launches]
          .sort((a, b) => b.published.localeCompare(a.published))
          .slice(0, 3)
          .map((l) => ({ url: l.url, title: l.title, sub: l.tagline, published: l.published }));

  const entries: Entry[] = [];
  if (yc) {
    entries.push({
      id: "yc",
      code: "YC",
      program: "Y Combinator",
      href: yc.applyUrl,
      event: closed ? `${yc.batch}: applications closed` : `${yc.batch}: applications close`,
      days: closed || !ycDay || !now ? null : daysUntil(ycDay.toISOString(), now),
      date: closed ? `Closed ${yc.deadline}` : yc.deadline,
      detail: (
        <>
          Decisions by {yc.decisions}
          {yc.afterDeadline ? ". Late applications are still read." : "."}
        </>
      ),
    });
  }
  if (lfx) {
    entries.push({
      id: "lfx",
      code: "LF",
      program: "LFX Mentorship",
      href: "https://mentorship.lfx.linuxfoundation.org/",
      event: lfx.text,
      days: now ? daysUntil(lfx.date, now) : null,
      date: fmtDate(lfx.date, true),
      detail: "Paid, with CNCF and other Linux Foundation projects.",
    });
  }
  if (g) {
    entries.push({
      id: "gsoc",
      code: "GS",
      program: `GSoC ${g.year}`,
      href: "https://summerofcode.withgoogle.com/programs",
      event: next ? `GSoC: ${next.label}` : `GSoC ${g.year}: next milestone`,
      days: next && now ? daysUntil(next.date, now) : null,
      date: next ? fmtDate(next.date, true) : now ? `${Number(g.year) + 1} not announced yet` : "",
      detail: <>Phase: {gsocPhase(g.phase).toLowerCase().replace(/^\w/, (m) => m.toUpperCase())}. The whole season is in the next section.</>,
    });
  }
  // Soonest first; unknown dates go last.
  const ordered = now ? [...entries].sort((a, b) => (a.days ?? 1e9) - (b.days ?? 1e9)) : entries;

  return (
    <section ref={ref} id="programs" className={sec.section} aria-labelledby="programs-title">
      <SectionHead id="programs-title" title="Deadlines and news, in one place.">
        The dates contributors plan around: LFX Mentorship applications, each Google Summer of Code milestone and Y
        Combinator&rsquo;s application deadline, counted down from today. Beside them, news from the programs and what just
        launched on Product Hunt. Every date is read from its source.
      </SectionHead>

      <div className={s.layout}>
        <Bay name="Schedule" which="plain" hint="Soonest first, counted from today" className={s.schedule}>
          <ul className={s.rack}>
            {ordered.map((e) => (
              <li key={e.id}>
                <Strip
                  size="lg"
                  kind="plain"
                  callsign={e.code}
                  title={e.event}
                  note={e.detail}
                  who={e.program}
                  age={e.date}
                  extra={<DaysBox days={e.days} />}
                  state={stateFor(e.days)}
                  href={e.href}
                  external
                  data={{ "data-wrap-title": "", "data-wrap-note": "" }}
                  label={`${e.event}, ${e.date}${e.days !== null ? `, in ${e.days} days` : ""}. Opens ${e.program}.`}
                />
              </li>
            ))}
          </ul>
        </Bay>

        {/* the app's News panel: program news and Product Hunt behind one switch, headed like the schedule */}
        <Bay
          name="News"
          which="plain"
          id="news"
          className={s.ph}
          tools={
            <span className={s.seg} role="group" aria-label="Which news">
              <button type="button" aria-pressed={feed === "programs"} onClick={() => setFeed("programs")}>
                Programs
              </button>
              <button type="button" aria-pressed={feed === "launches"} onClick={() => setFeed("launches")}>
                Product Hunt
              </button>
            </span>
          }
        >
          <div className={s.news}>
            <p className={s.newsNote}>
              {feed === "programs" ? (
                "From Google's Open Source blog, Outreachy, CNCF mentorship and Summer of Bitcoin."
              ) : (
                <>
                  What just launched on{" "}
                  <a href="https://www.producthunt.com" target="_blank" rel="noreferrer">
                    Product Hunt
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                </>
              )}
            </p>
            {items.length ? (
              <ol className={s.launches} key={feed}>
                {items.map((l, i) => (
                  <li key={l.url} style={{ "--i": i } as CSSProperties}>
                    <a href={l.url} target="_blank" rel="noreferrer" title={l.title}>
                      <span className={s.lTitle}>{l.title}</span>
                      <span className={s.lTag}>{l.sub}</span>
                    </a>
                    <span className={s.lDate}>{fmtDate(l.published)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={s.down}>
                {feed === "programs"
                  ? "None of the program feeds answered, or nothing new in six months."
                  : "Product Hunt’s feed didn’t answer just now."}
              </p>
            )}
          </div>
        </Bay>
      </div>

      <p className={s.fetched}>
        <LiveTag>Live</LiveTag>
        Fetched {fmtDate(data.fetchedAt)} at {data.fetchedAt.slice(11, 16)} UTC from the sources linked on each strip.
      </p>
    </section>
  );
}
