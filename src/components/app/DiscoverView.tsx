"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Eye, MessageSquare, ShieldCheck, Star } from "lucide-react";
import { PrintText } from "@/components/print/PrintText";
import { Callsign } from "@/components/kit/Kit";
import { compactStars } from "@/lib/format";
import { assignCodes } from "@/lib/carriers";
import { fetchDiscovery, fetchFirstIssues, fetchTopicPublic, type FirstIssue, type FoundRepoGql } from "@/lib/github";
import type { Discovery, FirstIssues } from "@/lib/programs";
import { sampleFirstIssues, sampleWatched } from "@/lib/sample-board";
import { toggleShortlist, unwatchIssue, useAuth, useMeta, useSettings, watchIssue } from "@/lib/store";
import { isLanguage, SERVER_TOPICS } from "@/lib/topics";
import { watchKey } from "@/lib/watch";
import { fmtDate } from "@/lib/time";
import { useBoard } from "./BoardProvider";
import { Interests } from "./Interests";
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

const LIMITED = "GitHub search is rate-limiting right now; try again in a minute.";

export function DiscoverView() {
  const { mode } = useBoard();
  const auth = useAuth();
  const { interests } = useSettings();
  const meta = useMeta();
  const reqKey = `${interests.join(",")}|${mode}|${auth?.token ?? ""}`;
  const [result, setResult] = useState<{ key: string; repos: Repo[]; error: string | null } | null>(null);
  const known = interests.filter(isLanguage);
  const langs = (known.length ? known : ["typescript", "python"]).slice(0, 3).join(",");
  const issuesKey = `${langs}|${mode}|${auth?.token ?? ""}`;
  const [checked, setChecked] = useState<{ key: string; issues: FirstIssue[]; issuesAt: string | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!interests.length || mode === "none") return;
    let alive = true;
    const run = async () => {
      try {
        if (mode === "live" && auth) {
          const repos = await fetchDiscovery(auth.token, interests);
          if (alive) setResult({ key: reqKey, repos: repos.map(fromGql), error: null });
        } else {
          // Topics Spool's server knows go through it, cached for an hour. Any other goes straight to GitHub on this browser's own allowance.
          const asked = interests.slice(0, 4);
          const served = asked.filter((t) => SERVER_TOPICS.has(t));
          const own = asked.filter((t) => !SERVER_TOPICS.has(t));
          const [d, extra] = await Promise.all([
            served.length ? fetch(`/api/discover?topics=${encodeURIComponent(served.join(","))}`).then((r) => r.json() as Promise<Discovery>) : null,
            Promise.allSettled(own.map((t) => fetchTopicPublic(t))),
          ]);
          if (!alive) return;
          const found = [...(d?.repos ?? []), ...extra.flatMap((r) => (r.status === "fulfilled" ? r.value : []))];
          const refused = extra.find((r): r is PromiseRejectedResult => r.status === "rejected");
          setResult({
            key: reqKey,
            repos: [...new Map(found.map((r) => [r.full, r])).values()]
              .sort((a, b) => b.stars - a.stars)
              .slice(0, 10)
              .map((r) => ({ ...r, matched: interests.filter((i) => r.topics.includes(i) || r.language?.toLowerCase() === i) })),
            error: d?.live === false ? LIMITED : refused ? (refused.reason as Error).message : null,
          });
        }
      } catch (e) {
        if (alive) setResult((prev) => ({ key: reqKey, repos: prev?.repos ?? [], error: e instanceof Error ? e.message : "Search failed." }));
      }
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey]);

  // Apart from the repos, because checking every issue takes about ten seconds.
  const wanted = interests.length > 0 && mode !== "none" && mode !== "sample";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    const run = async () => {
      try {
        const d =
          mode === "live" && auth
            ? { ...(await fetchFirstIssues(auth.token, langs.split(","))), live: true }
            : ((await fetch(`/api/first-issues?langs=${encodeURIComponent(langs)}`).then((r) => r.json())) as FirstIssues);
        if (alive) setChecked({ key: issuesKey, issues: d.issues ?? [], issuesAt: d.fetchedAt, error: d.live ? null : LIMITED });
      } catch (e) {
        if (alive) setChecked({ key: issuesKey, issues: [], issuesAt: null, error: e instanceof Error ? e.message : "Search failed." });
      }
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issuesKey, wanted]);

  const loading = interests.length > 0 && result?.key !== reqKey;
  const empty = !interests.length;
  const repos = useMemo<Repo[] | null>(() => (empty ? [] : (result?.repos ?? null)), [empty, result]);
  const check = checked?.key === issuesKey ? checked : null;
  const issues = useMemo<FirstIssue[] | null>(() => (empty ? [] : mode === "sample" ? sampleFirstIssues() : (check?.issues ?? null)), [empty, mode, check]);
  const issuesError = check?.error ?? null;
  const issuesAt = issues?.length && check?.issuesAt ? new Date(check.issuesAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : null;
  const error = (result?.key === reqKey ? result.error : null) ?? issuesError;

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

      <WatchPanel codeFor={(r) => codes.get(r)} />

      <section className={p.panel}>
        <div className={p.panelHead}>
          <h2>Your interests</h2>
          <p>Also used to match GSoC orgs and launches on the Programs tab.</p>
        </div>
        <div className={s.interests}>
          <Interests />
        </div>
      </section>

      {error && <p className={p.error}>{error}</p>}

      <div className={p.grid2}>
        <section className={p.panel} aria-busy={loading}>
          <div className={p.panelHead}>
            <div>
              <h2>Young repos</h2>
              <p>Made in the last 150 days, under 3,000 stars, {mode === "live" ? "best match first" : "most starred first"}</p>
            </div>
            <span className={`${p.tag} ${p.tagLive}`}>Live from GitHub</span>
          </div>
          {!repos ? (
            <div className={p.loading}>
              <span className="shimmer">Searching GitHub…</span>
            </div>
          ) : repos.length === 0 ? (
            <p className={p.empty}>{interests.length ? "No young repos matched. Try a broader topic." : "Add an interest to start."}</p>
          ) : (
            <ul className={p.list} data-loading={loading || undefined}>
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

        <section className={p.panel}>
          <div className={p.panelHead}>
            <div>
              <h2>Good first issues</h2>
              {mode === "sample" ? (
                <p>Invented issues that show how the list looks.</p>
              ) : (
                <p>
                  Opened in the last 90 days, in active repos with 30 stars or more.
                  {issuesAt && ` When Spool checked at ${issuesAt} each had no assignee, no linked pull request and no comment from outside the project.`}
                </p>
              )}
            </div>
            {mode === "sample" ? <span className={p.tag}>Sample data</span> : <span className={`${p.tag} ${p.tagLive}`}>Live from GitHub</span>}
          </div>
          {!issues ? (
            <div className={p.loading}>
              <span className="shimmer">Checking issues on GitHub. This takes about 10 seconds.</span>
            </div>
          ) : issues.length === 0 ? (
            !issuesError && <p className={p.empty}>{empty ? "Add an interest to start." : "No good first issue in your languages passed the check just now. Try another language."}</p>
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
      </div>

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
