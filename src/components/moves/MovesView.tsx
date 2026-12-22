"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Callsign, StripButton, StripLink } from "@/components/kit/Kit";
import { Strip } from "@/components/kit/Strip";
import { PrintText } from "@/components/print/PrintText";
import { ago } from "@/lib/classify";
import { FACES } from "@/lib/faces";
import { GitHubError, parseLogin } from "@/lib/github";
import { movesReminder, saveIcs } from "@/lib/ics";
import { nextMoves, sinceLine, type Move } from "@/lib/moves";
import { paceLine, type Pace } from "@/lib/pace";
import { fetchPaces, fetchPublicBoard, type PublicBoard, type PublicPr } from "@/lib/public-board";
import { publicBoardStore, saveBoard, useSettings } from "@/lib/store";
import { useNow } from "@/lib/time";
import { UsernameForm } from "./UsernameForm";
import s from "./moves.module.css";

const FRESH = 15 * 60000;
const WORDS = ["", "One move", "Two moves", "Three moves"];

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const useHash = () => useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => null);

type Load = { key: string; board?: PublicBoard; earlier?: PublicBoard | null; error?: string; unknown?: boolean; step?: [number, number] };

export function MovesView() {
  const hash = useHash();
  const now = useNow();
  const { staleDays } = useSettings();
  const parsed = useMemo(() => (hash ? parseLogin(hash) : null), [hash]);
  const login = parsed && "login" in parsed ? parsed.login : null;

  const [again, setAgain] = useState({ login: "", times: 0 });
  const attempt = again.login === login ? again.times : 0;
  const [load, setLoad] = useState<Load | null>(null);
  const key = `${login}:${attempt}`;
  const mine = load?.key === key ? load : null;
  const heading = useRef<HTMLHeadingElement>(null);
  /** the name whose answer they pressed a button for */
  const asked = useRef<string | null>(null);
  /** the last load that finished, which a Back and Forward can show again */
  const done = useRef("");
  const retry = useCallback(() => {
    asked.current = login;
    setAgain((a) => ({ login: login ?? "", times: a.login === login ? a.times + 1 : 1 }));
  }, [login]);
  const onAsk = useCallback(
    (name: string) => {
      asked.current = name;
      if (name === login) retry();
    },
    [login, retry],
  );

  useEffect(() => {
    if (!login) return;
    let alive = true;
    const leave = new AbortController();
    const put = (l: Omit<Load, "key">) => alive && setLoad({ key, ...l });
    const saved = publicBoardStore.read().board;
    const previous = saved?.login.toLowerCase() === login.toLowerCase() ? saved : null;
    const fresh = previous && !previous.limited && !previous.failed && !previous.missing.length && (attempt === 0 || done.current === key) && Date.now() - Date.parse(previous.at) < FRESH;
    (fresh ? Promise.resolve(previous) : fetchPublicBoard(previous?.login ?? login, { staleDays, previous, signal: leave.signal, onProgress: (read, of) => put({ step: [read, of] }) }))
      .then((board) => {
        if (!alive) return;
        const earlier = saveBoard(board);
        done.current = key;
        put({ board, earlier });
      })
      .catch((e) => put({ error: e instanceof Error ? e.message : "Couldn't read GitHub just now.", unknown: e instanceof GitHubError && e.status === 422 }));
    return () => {
      alive = false;
      leave.abort();
    };
  }, [login, attempt, key, staleDays]);

  const board = mine?.board;
  const out = board && now ? nextMoves(board, staleDays, now) : null;
  const n = out?.top.length ?? 0;
  const answered = !!login && (!!mine?.error || !!out);
  const headline = board && out ? headlineFor(board, out) : "";

  // The button they pressed is gone by now, so take them to the answer.
  useEffect(() => {
    if (asked.current !== login) asked.current = null;
    else if (login && answered) {
      asked.current = null;
      heading.current?.focus();
    }
  }, [answered, key, login]);
  const face = mine?.error ? FACES.sad : !login ? FACES.watch : !out ? FACES.focus : n ? FACES.wink : FACES.glad;

  return (
    <main className={s.page}>
      <header className={s.top}>
        <Link href="/" className={s.brand} aria-label="Spool, home">
          <PrintText value={face} length={5} decorative />
          <span>Spool</span>
        </Link>
      </header>
      {/* always here, because a live region that arrives with its words already in it is often not read out */}
      <p className="sr-only" role="status">
        {!login || mine?.error ? "" : headline || `Reading ${login}'s pull requests from GitHub.`}
      </p>

      {!login ? (
        <section className={s.ask}>
          <h1 className={s.title}>Your next three moves on GitHub.</h1>
          <UsernameForm key={hash ?? ""} initial={hash ?? ""} initialError={parsed && "error" in parsed ? parsed.error : ""} onAsk={onAsk} />
        </section>
      ) : mine?.error ? (
        <section className={s.ask}>
          <h1 ref={heading} tabIndex={-1} className={s.title}>
            Couldn&rsquo;t read @{login}&rsquo;s pull requests.
          </h1>
          <p className={s.lede} role="alert">
            {mine.error}
          </p>
          <div className={s.actions}>
            <StripButton variant={mine.unknown ? "quiet" : "primary"} onClick={retry}>
              Try again
            </StripButton>
          </div>
          {/* one main action: a name GitHub doesn't have needs another name, anything else needs another try */}
          <UsernameForm label="Or try another username" quiet={!mine.unknown} onAsk={onAsk} />
        </section>
      ) : !out || !board ? (
        <section className={s.ask}>
          <h1 className={s.title}>Three moves for @{login}</h1>
          <p className={s.lede}>
            <span className="shimmer">{mine?.step?.[1] ? `Read ${mine.step[0]} of ${mine.step[1]} threads…` : "Finding open pull requests…"}</span>
          </p>
          <ol className={s.moves} aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <li key={i} className={s.ghost} />
            ))}
          </ol>
        </section>
      ) : (
        <Result board={board} earlier={mine?.earlier ?? null} out={out} now={now!} retry={retry} headline={headline} heading={heading} />
      )}
    </main>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Out = ReturnType<typeof nextMoves>;

const unknownIn = (out: Out) => out.unread + out.unlisted;
/* A search GitHub cut short can't back "nothing is waiting". */
const cutShort = (board: PublicBoard) => (board.total > 0 ? board.missing.length > 0 : board.missing.includes("some open PRs"));

function headlineFor(board: PublicBoard, out: Out) {
  const who = `@${board.login}`;
  if (out.top.length) return `${WORDS[out.top.length]} for ${who}`;
  return unknownIn(out) || cutShort(board) ? `No clear move for ${who}` : `Nothing is waiting on ${who}`;
}

/* Only a merge or a reply worth asking for raises "is this silence normal here?" */
const waits = (m: Move) => m.kind === "merge" || m.kind === "ask";

const LISTED = 30;
type PrGroupProps = { name: string; count: number; prs: PublicPr[]; cut?: boolean; open: boolean; now: number };

/* The PRs behind one count, as links. `cut` says GitHub's own list stopped at 100. */
function PrGroup({ name, count, prs, cut, open, now }: PrGroupProps) {
  const shown = prs.slice(0, LISTED);
  const rest = shown.length ? count - shown.length : 0;
  return (
    <details className={s.group} open={open}>
      <summary>
        <ChevronDown size={16} aria-hidden="true" />
        {name}
      </summary>
      {shown.length > 0 && (
        <ul>
          {shown.map(({ node }) => {
            const days = Math.floor((now - Date.parse(node.updatedAt)) / 86400000);
            return (
              <li key={node.id}>
                <a href={node.url} target="_blank" rel="noreferrer">
                  {node.title}
                </a>
                <span>
                  {node.repository.nameWithOwner}#{node.number}, quiet for {days < 1 ? "under a day" : plural(days, "day")}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {(rest > 0 || cut) && (
        <p>
          {rest > 0 && `And ${rest} more on GitHub. `}
          {cut && "GitHub listed only the newest 100."}
        </p>
      )}
    </details>
  );
}

type ResultProps = { board: PublicBoard; earlier: PublicBoard | null; out: Out; now: number; retry: () => void; headline: string; heading: RefObject<HTMLHeadingElement | null> };

function Result({ board, earlier, out, now, retry, headline, heading }: ResultProps) {
  const n = out.top.length;
  const unknown = unknownIn(out);
  const cut = cutShort(board);
  const since = sinceLine(earlier, board, out.moves, now);
  // Asked for once the moves are on screen, so they never wait on it.
  const [paces, setPaces] = useState<Record<string, Pace>>({});
  const repos = out.top.filter(waits).map((m) => m.repo).join(" ");
  useEffect(() => {
    if (!repos) return;
    const leave = new AbortController();
    void fetchPaces(repos.split(" "), { signal: leave.signal, onPace: (repo, pace) => setPaces((all) => ({ ...all, [repo]: pace })) });
    return () => leave.abort();
  }, [repos]);
  const { lists } = out;
  const groups = [
    { id: "later", name: `${plural(out.more, "more move")} after these`, count: out.more, prs: lists.later },
    { id: "them", name: `${out.them} waiting on someone else`, count: out.them, prs: lists.them },
    { id: "cold", name: `${out.cold} untouched for over 90 days`, count: out.cold, prs: lists.cold },
    { id: "unread", name: `${unknown} not read`, count: unknown, prs: lists.unread, cut: out.unlisted > 0 && board.prs.length >= 100 },
  ].filter((g) => g.count > 0);
  // With no move to show, the first list opens by itself.
  const first = n ? -1 : groups.findIndex((g) => g.prs.length > 0);
  return (
    <section className={s.ask}>
      <h1 ref={heading} tabIndex={-1} className={s.title}>
        {headline}
      </h1>
      {since && <p className={s.facts}>{since}</p>}
      {n > 0 ? (
        <ol className={s.moves}>
          {out.top.map((m) => (
            <li key={m.id} className={s.move}>
              <h2 className={s.say}>
                {m.say} <span className={s.where}>on {m.repo}</span>
              </h2>
              <p className={s.why}>
                {m.why}
                {waits(m) && paces[m.repo] && <span className={s.pace}>{paceLine(paces[m.repo], m.createdAt, now)}</span>}
              </p>
              <Strip
                kind="pr"
                callsign={<Callsign repo={m.repo} onStrip />}
                num={m.num}
                title={m.title}
                data={{ "data-wrap-title": "" }}
                quiet={m.quiet}
                state={m.kind === "merge" || m.kind === "ask" ? "stalled" : "you"}
                size="lg"
                href={m.url}
                external
              />
            </li>
          ))}
        </ol>
      ) : (
        <p className={s.lede}>
          {unknown
            ? "Nothing in the threads Spool could read. Some weren't read, so this isn't the whole picture."
            : cut
              ? "Nothing in what GitHub answered. This isn't the whole picture."
              : board.total === 0
                ? "There are no open pull requests on other people's public repos."
                : out.them
                  ? "Every pull request active in the last 90 days is with someone else."
                  : "No pull request was active in the last 90 days."}
        </p>
      )}
      {groups.length > 0 && (
        <div className={s.groups}>
          {groups.map(({ id, ...g }, i) => (
            <PrGroup key={id} {...g} open={i === first} now={now} />
          ))}
        </div>
      )}
      {(board.limited || board.failed > 0 || board.missing.length > 0) && (
        <p className={s.facts}>
          {board.limited && "GitHub stopped answering without a token. Its limit covers everyone on your network. "}
          {board.failed > 0 && `GitHub didn't answer for ${plural(board.failed, "thread")}. Check again in a minute. `}
          {board.missing.length > 0 && `GitHub didn't answer fully about ${board.missing.join(", ")}.`}
        </p>
      )}
      <div className={s.actions}>
        {board.total === 0 ? (
          <StripLink href="/board/discover">Find a first issue</StripLink>
        ) : (
          <>
            <StripButton onClick={() => saveIcs(movesReminder(board.login), "spool-three-moves.ics")}>Remind me on weekdays</StripButton>
            <StripLink href="/#connect" variant="quiet">
              See every thread with a token
            </StripLink>
          </>
        )}
        <StripButton variant="quiet" onClick={retry}>
          Check again
        </StripButton>
      </div>
      <p className={s.facts}>
        Public pull requests on other people&rsquo;s repos, read from GitHub{" "}
        {ago(board.at, now) === "now" ? "just now" : `${ago(board.at, now)} ago`}.{" "}
        {board.total === 0
          ? "Bookmark this page to come back to it."
          : "The reminder is a calendar file that repeats on weekdays at 9:00. For Google Calendar, import it on a computer. Or bookmark this page."}
      </p>
    </section>
  );
}
