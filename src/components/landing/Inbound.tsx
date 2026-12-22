"use client";

import { CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { Strip } from "@/components/kit/Strip";
import { PrintText } from "@/components/print/PrintText";
import { assignCodes } from "@/lib/carriers";
import { FACES } from "@/lib/faces";
import { compactStars } from "@/lib/format";
import { getJson, NO_SEARCH } from "@/lib/http";
import type { Discovery } from "@/lib/programs";
import { fmtDate } from "@/lib/time";
import { LANDING_TOPICS } from "@/lib/topics";
import { LiveTag } from "./LiveTag";
import { useSectionFace } from "./mood";
import { SectionHead } from "./SectionHead";
import sec from "./section.module.css";
import s from "./inbound.module.css";

const SHOWN = 6;
const MAX_TOPICS = 3;

export function Inbound({ initial }: { initial: Discovery }) {
  const ref = useRef<HTMLElement>(null);
  const [topics, setTopics] = useState<string[]>(initial.topics);
  const topicsKey = [...topics].sort().join(",");
  const [res, setRes] = useState<{ key: string; data: Discovery; error: string | null }>({
    key: [...initial.topics].sort().join(","),
    data: initial,
    error: initial.live ? null : NO_SEARCH,
  });

  useEffect(() => {
    if (res.key === topicsKey) return;
    const ctrl = new AbortController();
    getJson<Discovery>(`/api/discover?topics=${encodeURIComponent(topicsKey)}`, ctrl.signal)
      .then((d) => setRes({ key: topicsKey, data: d, error: d.live ? null : NO_SEARCH }))
      .catch((e) => {
        if (e.name !== "AbortError") setRes((prev) => ({ key: topicsKey, data: { ...prev.data, repos: [], live: false }, error: e.message }));
      });
    return () => ctrl.abort();
  }, [topicsKey, res.key]);

  const loading = res.key !== topicsKey;
  const data = res.data;
  const codes = useMemo(() => assignCodes(data.repos.map((r) => r.full)), [data.repos]);
  const error = loading ? null : res.error;
  const full = topics.length >= MAX_TOPICS;

  useSectionFace(ref, loading ? FACES.focus : error ? FACES.sad : FACES.stars);

  const toggle = (t: string) =>
    setTopics((cur) => (cur.includes(t) ? (cur.length > 1 ? cur.filter((x) => x !== t) : cur) : cur.length < MAX_TOPICS ? [...cur, t] : cur));

  return (
    <section ref={ref} id="inbound" className={sec.section} aria-labelledby="inbound-title">
      <SectionHead id="inbound-title" title="Fresh repos in the topics you follow.">
        Spool searches GitHub for repos made in the last five months in your topics with fewer than 3,000 stars. The most
        starred come first. Pick up to three topics and it searches again.
      </SectionHead>

      <div className={s.picker}>
        <p className={s.pickerHead} id="inbound-topics">
          Your topics
          <span className={s.pickerCount}>
            {topics.length} of {MAX_TOPICS} picked
            {full && <span>. Remove one to swap it</span>}
          </span>
        </p>
        <div className={s.topics} role="group" aria-labelledby="inbound-topics">
          {LANDING_TOPICS.map((t) => {
            const on = topics.includes(t);
            const locked = on && topics.length === 1;
            const blocked = !on && full;
            return (
              <button
                key={t}
                type="button"
                className={s.topic}
                aria-pressed={on}
                aria-disabled={locked || blocked || undefined}
                title={locked ? "Keep at least one topic" : blocked ? "Three topics picked. Remove one first." : undefined}
                onClick={() => toggle(t)}
              >
                {on ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : <Plus size={15} strokeWidth={2.5} aria-hidden="true" />}
                {t}
              </button>
            );
          })}
        </div>
      </div>

      <div className={`${sec.panel} ${s.results}`} data-shine aria-busy={loading}>
        <div className={s.resultsHead}>
          <p className={s.caption} aria-live="polite">
            {loading ? (
              <span className="shimmer">Searching GitHub…</span>
            ) : (
              !error && `${Math.min(SHOWN, data.repos.length)} repos under 3,000 stars in ${data.topics.join(", ")}, most starred first`
            )}
          </p>
          {!loading && !error && data.live && <LiveTag>Live from GitHub search</LiveTag>}
        </div>
        {error && (
          <div className={s.error} role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => setRes((prev) => ({ ...prev, key: "" }))}>
              Try again
            </button>
          </div>
        )}

        {/* keyed by the search so a new result set deals in fresh */}
        <ol className={s.grid} key={res.key} data-loading={loading || undefined}>
          {data.repos.slice(0, SHOWN).map((r, i) => {
            const [owner, name] = r.full.split("/");
            const stars = compactStars(r.stars);
            return (
              <li key={r.full} style={{ "--i": i } as CSSProperties}>
                <Strip
                  size="lg"
                  kind="plain"
                  callsign={codes.get(r.full) ?? ""}
                  title={
                    <>
                      <span className={s.owner}>{owner}/</span>
                      {name}
                    </>
                  }
                  note={r.description || "No description."}
                  who={r.language ?? "No language"}
                  age={`Created ${fmtDate(r.created)}`}
                  extra={
                    <span className={s.stars}>
                      <PrintText value={stars} length={stars.length} introOnView introDelay={i * 80} label={`${r.stars} stars`} />
                      <span>stars</span>
                    </span>
                  }
                  href={r.url}
                  external
                  label={`${r.full}, ${r.stars} stars. Opens on GitHub.`}
                />
              </li>
            );
          })}
          {!data.repos.length && !loading && !error && <li className={s.empty}>No repos matched. Try a broader topic.</li>}
        </ol>
      </div>
    </section>
  );
}
