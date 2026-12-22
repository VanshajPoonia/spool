"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Eye, MessageSquare, ShieldCheck, Star } from "lucide-react";
import { PrintText } from "@/components/print/PrintText";
import { Callsign } from "@/components/kit/Kit";
import { compactStars } from "@/lib/format";
import { getJson, NO_SEARCH } from "@/lib/http";
import { assignCodes } from "@/lib/carriers";
import { fetchDiscovery, fetchFirstIssues, fetchTopicPublic, type FoundRepoGql } from "@/lib/github";
import type { Discovery, FirstIssues } from "@/lib/programs";
import { sampleFirstIssues, sampleWatched } from "@/lib/sample-board";
import { readMeta, readSettings, toggleShortlist, unwatchIssue, useAuth, useMeta, watchIssue } from "@/lib/store";
import { isLanguage, SERVER_TOPICS } from "@/lib/topics";
import { watchKey } from "@/lib/watch";
import { fmtDate } from "@/lib/time";
import { useBoard } from "./BoardProvider";
import { FirstLanguages, Interests } from "./Interests";
import { useInterests } from "./useInterests";
import { useList } from "./useList";
import { WatchPanel } from "./WatchPanel";
import p from "./page.module.css";
import s from "./discover.module.css";

type Repo = { full: string; description: string; url: string; stars: number; created: string; language: string | null; matched: string[] };

function fromGql(r: FoundRepoGql & { matched: string[] }): Repo {
  return {
    full: r.nameWithOwner,
    description: r.description ?? "",
    url: r.url,
    stars: r.stargazerCount,
    created: r.createdAt,
    language: r.primaryLanguage?.name ?? null,
    matched: r.matched,
  };
}

const NONE: Repo[] = [];

/* A list that didn't come. The button stays while it tries again, and can't be pressed twice. */
function Failed({ words, list }: { words: string | null; list: { retrying: boolean; retry: () => void } }) {
  return (
    <div className={s.failed}>
      {words && <p role="alert">{words}</p>}
      <button type="button" className={p.btn} onClick={list.retry} disabled={list.retrying}>
        Try again
      </button>
    </div>
  );
}

export function DiscoverView() {
  const { mode, ready } = useBoard();
  const auth = useAuth();
  const interests = useInterests();
  const meta = useMeta();
  const own = mode === "live" && auth ? auth.token : "";
  const who = `${mode}|${own}`;

  // How the page stood when they arrived. It holds until they leave, so neither a pick nor a watch moves the page under them.
  const [arrival, setArrival] = useState<{ asking: boolean; watching: boolean } | null>(null);
  if (ready && !arrival) setArrival({ asking: !readSettings().interests.length, watching: Object.keys(readMeta().watch).length > 0 });
  // Next keeps a page you left and shows it again later, so leaving is what ends the visit.
  useEffect(() => () => setArrival(null), []);
  const asking = !!arrival?.asking && mode !== "sample";
  const watchLast = mode === "guest" && !!arrival && !arrival.watching;

  // The newest picks, because each search has room for a few and the last one picked has to count.
  const known = interests.filter(isLanguage);
  const langs = (known.length ? known.slice(-3) : ["javascript", "python"]).sort().join(",");

  const found = useList(ready, interests.length ? `${interests.join(",")}|${who}` : null, async (signal): Promise<{ repos: Repo[]; error: string | null }> => {
    if (own) return { repos: (await fetchDiscovery(own, interests.slice(-6), signal)).map(fromGql), error: null };
    // Topics Spool's server knows go through it, cached for an hour. Any other goes straight to GitHub on this browser's own allowance.
    const asked = interests.slice(-4);
    const served = asked.filter((t) => SERVER_TOPICS.has(t));
    const [[d], extra] = await Promise.all([
      Promise.allSettled([served.length ? getJson<Discovery>(`/api/discover?topics=${encodeURIComponent(served.join(","))}`, signal) : null]),
      Promise.allSettled(asked.filter((t) => !SERVER_TOPICS.has(t)).map((t) => fetchTopicPublic(t, signal))),
    ]);
    const answer = d.status === "fulfilled" ? d.value : null;
    const all = [...(answer?.repos ?? []), ...extra.flatMap((r) => (r.status === "fulfilled" ? r.value : []))];
    const refused = [d, ...extra].find((r) => r.status === "rejected");
    return {
      repos: [...new Map(all.map((r) => [r.full, r])).values()]
        .sort((a, b) => b.stars - a.stars)
        .slice(0, 10)
        .map((r) => ({ ...r, matched: interests.filter((i) => r.topics.includes(i) || r.language?.toLowerCase() === i) })),
      error: answer?.live === false ? NO_SEARCH : refused ? (refused.reason as Error).message : null,
    };
  });

  // Apart from the repos, because checking every issue takes about ten seconds.
  const checked = useList(ready, mode === "sample" ? null : `${langs}|${who}`, async (signal): Promise<FirstIssues> => {
    if (own) return { ...(await fetchFirstIssues(own, langs.split(","), signal)), live: true };
    const d = await getJson<FirstIssues>(`/api/first-issues?langs=${encodeURIComponent(langs)}`, signal);
    if (!d.live) throw new Error(NO_SEARCH);
    return d;
  });

  const repos = found.loading ? null : (found.data?.repos ?? NONE);
  const issues = useMemo(() => (mode === "sample" ? sampleFirstIssues() : checked.loading ? null : (checked.data?.issues ?? [])), [mode, checked.loading, checked.data]);
  const issuesAt = issues?.length && checked.data ? new Date(checked.data.fetchedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : null;
  const reposError = found.error ?? found.data?.error ?? null;

  const shortlist = useMemo(() => Object.values(meta.shortlist).sort((a, b) => b.addedAt.localeCompare(a.addedAt)), [meta.shortlist]);
  const codes = useMemo(
    () =>
      assignCodes([
        ...(repos ?? []).map((r) => r.full),
        ...(issues ?? []).map((i) => i.repository.nameWithOwner),
        ...shortlist.map((r) => r.full),
        ...(mode === "sample" ? sampleWatched().map((w) => w.item.repo) : Object.values(meta.watch).map((w) => w.repo)),
      ]),
    [repos, issues, shortlist, mode, meta.watch],
  );

  const watch = <WatchPanel codeFor={(r) => codes.get(r)} />;

  return (
    <div className={p.page}>
      <div className={p.head}>
        <div>
          <h1 className={p.h1}>Discover</h1>
          <p className={p.lede}>
            Young repos in your languages and topics, and good first issues with no sign that anyone has started. Watch an issue you
            might take, and save repos worth a look to your shortlist.
          </p>
        </div>
      </div>

      {!watchLast && watch}

      <section className={p.panel}>
        <div className={p.panelHead}>
          <h2 id="interests-title">{asking ? "Which languages do you know?" : "Your interests"}</h2>
          <p>{asking ? "Pick one or more. The list below changes at once, and you can change this later." : "Also used to match GSoC orgs and launches on the Programs tab."}</p>
        </div>
        <div className={s.interests}>{asking ? <FirstLanguages labelledBy="interests-title" /> : <Interests />}</div>
      </section>

      <div className={p.grid2}>
        <section className={p.panel} aria-busy={checked.loading}>
          <div className={p.panelHead}>
            <div>
              <h2>Good first issues</h2>
              {mode === "sample" ? (
                <p>Invented issues that show how the list looks.</p>
              ) : (
                <p>
                  Opened in the last 90 days, in active repos with 30 stars or more.
                  {issuesAt && ` When Spool checked at ${issuesAt} each had no assignee, no linked pull request and no comment from outside the project.`}
                  {!known.length && " Showing Python and JavaScript until you pick."}
                  {known.length > 3 && " Showing your three newest languages."}
                </p>
              )}
            </div>
            {mode === "sample" ? <span className={p.tag}>Sample data</span> : checked.data && <span className={`${p.tag} ${p.tagLive}`}>Live from GitHub</span>}
          </div>
          {(checked.error || checked.retrying) && <Failed words={checked.error} list={checked} />}
          {!issues ? (
            <div className={p.loading}>
              <span className="shimmer">Checking issues on GitHub. This takes about 10 seconds.</span>
            </div>
          ) : issues.length === 0 ? (
            !checked.error && <p className={p.empty}>No good first issue in your languages passed the check just now. Try another language.</p>
          ) : (
            <ul className={p.list}>
              {issues.map((i) => (
                <li key={i.id} className={`${p.item} ${s.issue}`}>
                  <Callsign repo={i.repository.nameWithOwner} size="sm" code={codes.get(i.repository.nameWithOwner)} />
                  <div className={p.itemMain}>
                    <a href={i.url} target="_blank" rel="noreferrer" className={p.itemTitle}>
                      {i.title}
                    </a>
                    <span className={p.itemSub}>
                      {i.repository.nameWithOwner}#{i.number} · {i.repository.primaryLanguage?.name ?? "—"} · {compactStars(i.repository.stargazerCount)} stars ·{" "}
                      {fmtDate(i.createdAt)}
                    </span>
                  </div>
                  <span className={s.comments} title="Comments">
                    <MessageSquare size={14} aria-hidden="true" /> {i.comments.totalCount}
                  </span>
                  {mode !== "sample" &&
                    (() => {
                      const key = watchKey(i.repository.nameWithOwner, i.number);
                      const on = !!meta.watch[key];
                      return (
                        <button
                          type="button"
                          className={p.iconBtn}
                          aria-pressed={on}
                          title={on ? "Stop watching" : "Watch this issue"}
                          onClick={() => (on ? unwatchIssue(key) : watchIssue({ repo: i.repository.nameWithOwner, number: i.number, title: i.title, url: i.url }))}
                        >
                          <Eye size={16} aria-hidden="true" />
                          <span className="sr-only">{on ? `Stop watching ${i.title}` : `Watch ${i.title}`}</span>
                        </button>
                      );
                    })()}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={p.panel} aria-busy={found.loading}>
          <div className={p.panelHead}>
            <div>
              <h2>Young repos</h2>
              <p>Made in the last 150 days, under 3,000 stars, {mode === "live" ? "best match first" : "most starred first"}</p>
            </div>
            {found.data && !reposError && <span className={`${p.tag} ${p.tagLive}`}>Live from GitHub</span>}
          </div>
          {(reposError || found.retrying) && <Failed words={reposError} list={found} />}
          {!repos ? (
            <div className={p.loading}>
              <span className="shimmer">Searching GitHub…</span>
            </div>
          ) : repos.length === 0 ? (
            !reposError && <p className={p.empty}>{interests.length ? "No young repos matched. Try a broader topic." : "Pick a language or topic to see young repos."}</p>
          ) : (
            <ul className={p.list}>
              {repos.map((r) => {
                const saved = !!meta.shortlist[r.full];
                return (
                  <li key={r.full} className={s.repo}>
                    <Callsign repo={r.full} code={codes.get(r.full)} />
                    <div className={p.itemMain}>
                      <a href={r.url} target="_blank" rel="noreferrer" className={p.itemTitle}>
                        {r.full}
                      </a>
                      <span className={p.itemSub}>{r.description || "No description."}</span>
                      <span className={s.matched}>
                        {r.language && <span>{r.language}</span>}
                        {r.matched.map((m) => (
                          <span key={m} data-m="">
                            {m}
                          </span>
                        ))}
                        <span>since {fmtDate(r.created)}</span>
                      </span>
                    </div>
                    <span className={s.stars}>
                      <PrintText value={compactStars(r.stars)} length={5} align="right" style={{ fontSize: "14px" }} label={`${r.stars} stars`} />
                    </span>
                    <span className={s.repoActions}>
                      {mode !== "guest" && (
                        <Link href={`/board/repos/${r.full}`} className={p.iconBtn} title="Can an outsider land work here?">
                          <ShieldCheck size={16} aria-hidden="true" />
                          <span className="sr-only">Check {r.full}</span>
                        </Link>
                      )}
                      <button type="button" className={p.iconBtn} aria-pressed={saved} onClick={() => toggleShortlist(r.full, r.url)} title={saved ? "Remove from shortlist" : "Add to shortlist"}>
                        <Star size={16} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
                        <span className="sr-only">{saved ? "Remove from shortlist" : "Add to shortlist"}</span>
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {watchLast && watch}

      <section className={p.panel}>
        <div className={p.panelHead}>
          <h2>Shortlist</h2>
          <p>Saved in this browser.</p>
        </div>
        {shortlist.length === 0 ? (
          <p className={p.empty}>Star a repo above to keep it here.</p>
        ) : (
          <ul className={s.short}>
            {shortlist.map((r) => (
              <li key={r.full}>
                <Callsign repo={r.full} size="sm" code={codes.get(r.full)} />
                <a href={r.url} target="_blank" rel="noreferrer">
                  {r.full}
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
                {mode !== "guest" && (
                  <Link href={`/board/repos/${r.full}`} className={p.iconBtn} title="Can an outsider land work here?">
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span className="sr-only">Check {r.full}</span>
                  </Link>
                )}
                <button type="button" className={p.iconBtn} onClick={() => toggleShortlist(r.full, r.url)} aria-label={`Remove ${r.full}`}>
                  <Star size={14} fill="currentColor" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
