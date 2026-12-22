"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, Check, CheckCheck, ChevronDown, Keyboard, Search, SlidersHorizontal } from "lucide-react";
import { Bay } from "@/components/kit/Strip";
import { PrintText } from "@/components/print/PrintText";
import { carrier } from "@/lib/carriers";
import type { Thread } from "@/lib/classify";
import { FACES } from "@/lib/faces";
import { SOURCE_WORDS, type Source } from "@/lib/github";
import { GOALS, ownerOf, sampleOrgs, type Goal } from "@/lib/orgs";
import { openPrsByOwner } from "@/lib/outsider";
import { prioRank, threadKey, type Prio } from "@/lib/plan";
import { planStoreFor, setPrio, snooze, togglePin, updateSettings, useMeta, useSettings } from "@/lib/store";
import { nearestRow, nextRow, type Place } from "@/lib/triage";
import { useBoard } from "./BoardProvider";
import { FirstRun } from "./FirstRun";
import { OPEN_THREAD } from "./openThread";
import { TodayStrip } from "./Today";
import { ThreadDetail } from "./ThreadDetail";
import { ThreadRow } from "./ThreadRow";
import s from "./board.module.css";

type Kind = "all" | "pr" | "issue" | "discussion";
// Discussions get a button only when the board has some; most people have none.
const KINDS: [Kind, string][] = [
  ["all", "All"],
  ["pr", "PRs"],
  ["issue", "Issues"],
  ["discussion", "Discussions"],
];
type Only = "delayed" | "new" | null;

// "of your 90 issues" reads better than "of 90 your issues".
const ofTotal = (total: number, words: string) => (words.startsWith("your ") ? `of your ${total} ${words.slice(5)}` : `of ${total} ${words}`);

function Loader() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setI((x) => x + 1), 1300);
    return () => window.clearInterval(id);
  }, []);
  const words = ["your PRs", "issues", "reviews", "mentions"];
  return (
    <div className={s.loader} role="status" aria-label="Loading your bay from GitHub">
      <span className={s.loaderFace}>
        <PrintText value={i % 2 ? FACES.watch : FACES.focus} length={5} decorative />
      </span>
      <span className="shimmer">Reading {words[i % words.length]} from GitHub…</span>
    </div>
  );
}

function Group({
  title,
  sub,
  which = "plain",
  items,
  empty,
  collapsible,
  defaultOpen = true,
  render,
  extra,
}: {
  title: string;
  sub: string;
  which?: "you" | "them" | "stalled" | "plain";
  items: Thread[];
  empty: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  render: (t: Thread) => React.ReactNode;
  extra?: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Bay
      name={title}
      which={which}
      hint={sub}
      className={s.group}
      count={<PrintText value={String(items.length)} length={2} align="right" label={`${items.length}`} />}
      tools={
        <>
          {extra}
          {collapsible && (
            <button type="button" className={s.collapse} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <ChevronDown size={18} aria-hidden="true" />
              <span className="sr-only">{open ? "Collapse" : "Expand"}</span>
            </button>
          )}
        </>
      }
    >
      {(!collapsible || open) && (items.length === 0 ? <p className={s.empty}>{empty}</p> : <ul className={s.rows}>{items.map(render)}</ul>)}
    </Bay>
  );
}

/* Type and goal in one menu, so the toolbar keeps to search, Stalled and New. */
function FilterMenu({
  kinds,
  kind,
  setKind,
  goals,
  goal,
  setGoal,
}: {
  kinds: [Kind, string][];
  kind: Kind;
  setKind: (k: Kind) => void;
  goals: [Goal, string][];
  goal: Goal | "all";
  setGoal: (g: Goal | "all") => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const on = Number(kind !== "all") + Number(goal !== "all");
  const option = (pressed: boolean, label: string, pick: () => void) => (
    <button key={label} type="button" role="menuitemradio" aria-checked={pressed} onClick={pick}>
      <Check size={14} aria-hidden="true" className={s.check} data-on={pressed || undefined} />
      {label}
    </button>
  );
  return (
    <div className={s.snooze} ref={ref}>
      <button type="button" className={s.tool} aria-haspopup="menu" aria-expanded={open} data-on={on || undefined} onClick={() => setOpen((o) => !o)}>
        <SlidersHorizontal size={15} aria-hidden="true" />
        Filter{on ? ` · ${on}` : ""}
      </button>
      {open && (
        <div className={`${s.menu} ${s.filterMenu}`} role="menu">
          <span className={s.menuHead}>Type</span>
          {kinds.map(([k, label]) => option(kind === k, label, () => setKind(k)))}
          {goals.length > 0 && (
            <>
              <span className={s.menuHead}>Goal</span>
              {option(goal === "all", "Any goal", () => setGoal("all"))}
              {goals.map(([g, label]) => option(goal === g, label, () => setGoal(g)))}
            </>
          )}
          {on > 0 && (
            <button
              type="button"
              role="menuitem"
              className={s.menuClear}
              onClick={() => {
                setKind("all");
                setGoal("all");
                setOpen(false);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ["j / k", "Next or previous thread, with its details"],
  ["Enter", "Go into the details"],
  ["o", "Open on GitHub"],
  ["p", "Pin or unpin"],
  ["s", "Snooze until tomorrow"],
  ["1 2 3", "Priority P1, P2, P3"],
  ["0", "Clear the priority"],
  ["/", "Filter"],
  ["Shift E", "Mark everything seen"],
  ["Esc", "Close details and go back to the row"],
];

const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
const rowButton = (id: string) => rowOf(id)?.querySelector<HTMLElement>(":scope > button") ?? null;
const focusRow = (id: string) => {
  rowButton(id)?.focus({ preventScroll: true });
  rowOf(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
};

export function BoardView() {
  const { threads, fresh, loading, error, mode, now, refresh, seeAll, see, fetchedAt, codeFor, login, pending, missing, more } = useBoard();
  const meta = useMeta();
  const settings = useSettings();
  const planSt = planStoreFor(mode === "sample");
  const plan = planSt.use();
  const prioOf = useCallback((t: Thread): Prio | null => plan.prio[threadKey(t.id)] ?? null, [plan.prio]);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [goal, setGoal] = useState<Goal | "all">("all");
  // Goals you've given orgs on the Orgs page; the filter shows only the ones in use.
  const investing = useMemo(() => (mode === "sample" ? (now ? sampleOrgs(now) : {}) : meta.investing), [mode, now, meta.investing]);
  const goals = useMemo(() => GOALS.filter(([g]) => Object.values(investing).some((o) => o.goal === g)), [investing]);
  const [repo, setRepo] = useState<string | null>(null);
  const [only, setOnly] = useState<Only>(null);
  const [sel, setSel] = useState<string | null>(null);
  // Goes up each time focus should move into the details, and back to 0 while j and k walk the rows.
  const [inside, setInside] = useState(0);
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const isSnoozed = useCallback((id: string) => !!meta.snoozed[id] && Date.parse(meta.snoozed[id]) > now, [meta.snoozed, now]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return threads.filter(
      (t) =>
        (kind === "all" || t.kind === kind) &&
        (goal === "all" || investing[ownerOf(t.repo)]?.goal === goal) &&
        (!repo || t.repo === repo) &&
        (only !== "delayed" || (t.next === "them" && t.tone === "wait")) &&
        (only !== "new" || fresh.has(t.id)) &&
        (!needle || `${t.title} ${t.repo} #${t.num} ${t.lastActor ?? ""} ${t.status}`.toLowerCase().includes(needle)),
    );
  }, [threads, q, kind, repo, only, fresh, goal, investing]);

  const groups = useMemo(() => {
    // Pins first, then the priority you gave it, then the group's own order.
    const pin = (a: Thread, b: Thread) => Number(!!meta.pins[b.id]) - Number(!!meta.pins[a.id]) || prioRank(prioOf(a)) - prioRank(prioOf(b));
    const live = filtered.filter((t) => !isSnoozed(t.id));
    // Issues you're taking sit in their own bay; one your PR covers is just watched.
    const claimed = (t: Thread) => !!t.claim && t.claim !== "covered" && t.next !== "done";
    const CLAIM_RANK = { taken: 0, assigned: 1, asked: 2, covered: 3 };
    const claims = live
      .filter(claimed)
      .sort((a, b) => pin(a, b) || CLAIM_RANK[a.claim!] - CLAIM_RANK[b.claim!] || Number(b.next === "you") - Number(a.next === "you") || a.lastAt.localeCompare(b.lastAt));
    const you = live
      .filter((t) => t.next === "you" && !claimed(t))
      .sort(
        (a, b) =>
          pin(a, b) ||
          (settings.youOrder === "oldest" ? a.lastAt.localeCompare(b.lastAt) : b.lastAt.localeCompare(a.lastAt)),
      );
    const them = live
      .filter((t) => t.next === "them" && !claimed(t))
      .sort((a, b) => pin(a, b) || Number(b.tone === "wait") - Number(a.tone === "wait") || b.quietDays - a.quietDays);
    const watch = live.filter((t) => t.next === "watch").sort((a, b) => pin(a, b) || b.lastAt.localeCompare(a.lastAt));
    const done = filtered.filter((t) => t.next === "done").sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));
    const snoozed = filtered.filter((t) => isSnoozed(t.id) && t.next !== "done");
    return { you, them, claims, watch, done, snoozed };
  }, [filtered, meta.pins, isSnoozed, settings.youOrder, prioOf]);

  const order = useMemo(
    () => [...groups.you, ...groups.them, ...groups.claims, ...groups.watch, ...groups.snoozed, ...groups.done],
    [groups],
  );
  // Where Esc goes back to, and where j and k carry on from. A filter or a fold can hide the row, so its neighbours are kept too.
  const last = useRef<Place>({ id: null, was: [] });
  const before = useRef<string[]>([]);
  useEffect(() => {
    const ids = order.map((t) => t.id);
    // Opening a new thread can take it off the New list at once, and then the order before still has it.
    if (sel && (sel !== last.current.id || rowOf(sel))) last.current = { id: sel, was: ids.includes(sel) ? ids : before.current };
    before.current = ids;
  }, [sel, order]);
  const selected = sel ? threads.find((t) => t.id === sel) ?? null : null;

  const repos = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of threads) if (t.next !== "done") m.set(t.repo, (m.get(t.repo) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [threads]);
  const hasDiscussions = useMemo(() => threads.some((t) => t.kind === "discussion"), [threads]);
  // Orgs where your open PRs reached the limit you set: land some before opening more.
  const atLimit = useMemo(
    () => (login ? [...openPrsByOwner(threads, login)].filter(([, n]) => n >= settings.orgPrLimit).sort((a, b) => b[1] - a[1]) : []),
    [threads, login, settings.orgPrLimit],
  );

  const select = useCallback(
    (t: Thread) => {
      setSel((cur) => (cur === t.id ? null : t.id));
      setInside((n) => n + 1);
      see(t);
    },
    [see],
  );
  const open = useCallback(
    (id: string) => {
      setSel(id);
      setInside((n) => n + 1);
      const t = threads.find((x) => x.id === id);
      if (t) see(t);
    },
    [threads, see],
  );
  const close = useCallback(() => {
    const ids = order.map((t) => t.id);
    const to = nearestRow(last.current, ids.filter(rowOf));
    if (to) {
      last.current = { id: to, was: ids };
      focusRow(to);
    } else searchRef.current?.focus();
    setSel(null);
  }, [order]);

  // Cmd+K hands a thread over when the board is already up, and comes with /board#thread=<id> from anywhere else.
  useEffect(() => {
    const take = () => {
      const m = window.location.hash.match(/^#thread=(.+)$/);
      if (!m) return;
      open(decodeURIComponent(m[1]));
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    const handed = (e: Event) => open((e as CustomEvent<string>).detail);
    const t = window.setTimeout(take, 0);
    window.addEventListener("hashchange", take);
    window.addEventListener(OPEN_THREAD, handed);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("hashchange", take);
      window.removeEventListener(OPEN_THREAD, handed);
    };
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) {
        if (e.key === "Escape") (el as HTMLInputElement).blur();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Only the rows on screen, because a folded group's threads are in `order` too.
      const drawn = order.filter((t) => rowOf(t.id));
      const go = (t: Thread | undefined) => {
        if (!t) return;
        setSel(t.id);
        setInside(0);
        see(t);
        focusRow(t.id);
      };
      const step = (by: 1 | -1) => {
        const to = nextRow(last.current, drawn.map((t) => t.id), by);
        go(drawn.find((t) => t.id === to));
      };
      if (e.key === "j") step(1);
      else if (e.key === "k") step(-1);
      else if (e.key === "Escape") {
        if (sel) close();
      } else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "?") setHelp((h) => !h);
      else if (e.key === "E" && e.shiftKey) seeAll();
      else if (selected) {
        if (e.key === "o") {
          if (mode !== "sample") window.open(selected.url, "_blank", "noopener");
        } else if (e.key === "p") togglePin(selected.id);
        else if (e.key === "s" && selected.next !== "done") {
          // Its neighbour now, because the row leaves the list the moment it is snoozed.
          const at = drawn.indexOf(selected);
          const next = drawn[at + 1] ?? drawn[at - 1];
          snooze(selected.id, 1);
          if (at >= 0 && next) go(next);
          else if (at >= 0) setSel(null);
        } else if (e.key === "Enter" && (el === document.body || el === rowButton(selected.id))) {
          // Without this the row's own click would close the details.
          e.preventDefault();
          setInside((n) => n + 1);
        } else if (e.key === "1" || e.key === "2" || e.key === "3") setPrio(planSt, threadKey(selected.id), Number(e.key) as Prio);
        else if (e.key === "0") setPrio(planSt, threadKey(selected.id), null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, sel, selected, see, seeAll, close, planSt, mode]);

  const row = (t: Thread) => (
    <ThreadRow
      key={t.id}
      t={t}
      code={codeFor(t.repo)}
      now={now}
      fresh={fresh.has(t.id)}
      pinned={!!meta.pins[t.id]}
      snoozedUntil={meta.snoozed[t.id]}
      note={meta.notes[t.id]}
      prio={prioOf(t)}
      planSt={planSt}
      selected={sel === t.id}
      dim={!!sel && sel !== t.id}
      sample={mode === "sample"}
      onSelect={select}
    />
  );

  const delayed = threads.filter((t) => t.next === "them" && t.tone === "wait" && !isSnoozed(t.id)).length;
  const filtering = !!(q || repo || only || kind !== "all" || goal !== "all");
  const youOrder = (
    <button
      type="button"
      className={s.order}
      onClick={() => updateSettings({ youOrder: settings.youOrder === "oldest" ? "newest" : "oldest" })}
      title="Change the order of threads on you"
    >
      <ArrowDownUp size={14} aria-hidden="true" />
      <span className={s.orderText}>{settings.youOrder === "oldest" ? "Longest waiting first" : "Newest first"}</span>
    </button>
  );
  const firstLoad = loading && threads.length === 0;

  return (
    <div className={s.page} data-detail={selected ? "" : undefined}>
      <div className={s.head}>
        <h1 className={s.h1}>Your bay</h1>
        {!firstLoad && (
          <p className={s.summary}>
            <span>
              <strong>{groups.you.length}</strong> on you
            </span>
            <span>
              <strong>{groups.them.length}</strong> on them
            </span>
            {delayed > 0 && (
              <span data-k="stalled">
                <strong>{delayed}</strong> stalled
              </span>
            )}
            {groups.claims.length > 0 && (
              <span>
                <strong>{groups.claims.length}</strong> {groups.claims.length === 1 ? "claim" : "claims"}
              </span>
            )}
            {atLimit.length > 0 && (
              <span data-k="limit" title={`${atLimit.map(([o, n]) => `${o}: ${n} open PRs`).join(", ")}. Your limit is ${settings.orgPrLimit} per org.`}>
                At your PR limit in <strong>{atLimit.length <= 2 ? atLimit.map(([o]) => o).join(" and ") : `${atLimit.length} orgs`}</strong>
              </span>
            )}
          </p>
        )}
      </div>
      <div className={s.top}>
        <div className={s.tools}>
          <label className={s.search}>
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Filter threads</span>
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by title, repo, person" />
            <kbd>/</kbd>
          </label>
          <FilterMenu
            kinds={KINDS.filter(([k]) => k !== "discussion" || hasDiscussions || kind === k)}
            kind={kind}
            setKind={setKind}
            goals={goals}
            goal={goal}
            setGoal={setGoal}
          />
          <div className={s.quick} role="group" aria-label="Show only">
            <button type="button" aria-pressed={only === "delayed"} onClick={() => setOnly((o) => (o === "delayed" ? null : "delayed"))} disabled={!delayed && only !== "delayed"}>
              <span className={s.quickLamp} data-k="delayed" aria-hidden="true" />
              Stalled
              <PrintText value={String(delayed)} length={2} align="right" tone={delayed ? "stop" : "dim"} label={`${delayed}`} />
            </button>
            <button type="button" aria-pressed={only === "new"} onClick={() => setOnly((o) => (o === "new" ? null : "new"))} disabled={!fresh.size && only !== "new"}>
              <span className={s.quickLamp} data-k="new" aria-hidden="true" />
              New
              <PrintText value={String(fresh.size)} length={2} align="right" tone={fresh.size ? undefined : "dim"} label={`${fresh.size}`} />
            </button>
          </div>
          <button type="button" className={s.tool} onClick={seeAll} disabled={fresh.size === 0} title="Mark everything seen (Shift E)">
            <CheckCheck size={16} aria-hidden="true" /> Mark seen
          </button>
          <button type="button" className={`${s.tool} ${s.keys}`} onClick={() => setHelp((h) => !h)} aria-expanded={help} title="Keyboard shortcuts (?)">
            <Keyboard size={16} aria-hidden="true" />
            <span className="sr-only">Keyboard shortcuts</span>
          </button>
        </div>
        {repos.length > 1 && (
          <div className={s.carriers} role="group" aria-label="Filter by repo">
            {repos.slice(0, 14).map(([r, n]) => (
              <button key={r} type="button" aria-pressed={repo === r} onClick={() => setRepo((cur) => (cur === r ? null : r))} title={r}>
                <span className={s.carrierCode}>{codeFor(r) ?? carrier(r).code}</span>
                <span className={s.carrierName}>{r.split("/")[1]}</span>
                <span className={s.carrierCount}>{n}</span>
              </button>
            ))}
          </div>
        )}
        {help && (
          <dl className={s.help}>
            {SHORTCUTS.map(([k, v]) => (
              <div key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {error && (
        <div className={s.error} role="alert">
          <span className={s.errorFace}>
            <PrintText value={FACES.sad} length={5} decorative />
          </span>
          <p>
            {error}
            {fetchedAt && threads.length > 0 ? " Showing the last bay Spool loaded." : ""}
          </p>
          <button type="button" onClick={refresh}>
            Try again
          </button>
        </div>
      )}

      {firstLoad ? (
        <Loader />
      ) : (
        <>
          <FirstRun />
          {pending.length > 0 && (
            <p className={s.pending} role="status">
              <span className="shimmer">Still reading {pending.join(", ")}…</span>
            </p>
          )}
          {!loading && missing.length > 0 && (
            <p className={s.pending} role="status">
              GitHub didn&apos;t answer for {missing.map((m) => SOURCE_WORDS[m]).join(", ")}. Anything Spool saw there before is still shown.
              <button type="button" onClick={refresh}>
                Try again
              </button>
            </p>
          )}
          <TodayStrip onOpen={(t) => open(t.id)} />
          <div className={s.columns}>
            <Group
              title="Your move"
              sub="Someone answered or asked."
              which="you"
              items={groups.you}
              empty={filtering ? "Nothing on you matches the filter." : "Nothing is waiting on you."}
              render={row}
              extra={youOrder}
            />
            <Group
              title="Their move"
              sub={`Stalled after ${settings.staleDays} days of quiet.`}
              which="them"
              items={groups.them}
              empty={filtering ? "Nothing on them matches the filter." : "You have no open PRs or issues waiting on others."}
              render={row}
            />
          </div>
          <div className={s.lower}>
            {groups.claims.length > 0 && (
              <Group
                title="Claims"
                sub="Issues you asked to take or were given."
                items={groups.claims}
                empty=""
                render={row}
              />
            )}
            <Group
              title="Watching"
              sub="Threads you commented on. Nothing owed either way."
              items={groups.watch}
              empty="You're not following any other threads."
              collapsible
              defaultOpen={groups.watch.length <= 6}
              render={row}
            />
            {groups.snoozed.length > 0 && (
              <Group title="Snoozed" sub="Back in the bay when the snooze ends." items={groups.snoozed} empty="" collapsible defaultOpen={false} render={row} />
            )}
            <Group
              title="Landed"
              sub="Merged or closed in the last 21 days."
              items={groups.done}
              empty="Nothing merged or closed in the last three weeks."
              collapsible
              defaultOpen={false}
              render={row}
            />
          </div>
          {more && (
            <p className={s.note}>
              Showing the latest {Object.entries(more).map(([src, c]) => `${c.shown} ${ofTotal(c.total, SOURCE_WORDS[src as Source])}`).join(", ")}.
            </p>
          )}
          {mode === "live" && threads.length === 0 && !loading && !error && (
            <p className={s.note}>GitHub returned no open threads for your account. Open a PR or comment somewhere and it will land here.</p>
          )}
        </>
      )}

      {selected && <ThreadDetail key={selected.id} t={selected} code={codeFor(selected.repo)} mode={mode} now={now} focus={inside} onClose={close} />}
    </div>
  );
}
