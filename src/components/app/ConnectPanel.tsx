"use client";

import Link from "next/link";
import { ReactNode, useState } from "react";
import { PrintText } from "@/components/print/PrintText";
import { SignOnForm, type SignOnPhase } from "@/components/landing/SignOn";
import { UsernameForm } from "@/components/moves/UsernameForm";
import { WIDE } from "@/lib/faces";
import { updateSettings, useSettings } from "@/lib/store";
import { useBoard } from "./BoardProvider";
import { TodayStrip } from "./Today";
import s from "./connect.module.css";

const COPY = {
  board: {
    title: "See what needs you next.",
    lede: "Type your GitHub username for your next three moves. To see every thread on one board, add a token below.",
  },
  repos: {
    title: "Your repos need GitHub.",
    lede: "This page is built from your own PRs and issues, so Spool needs a token that can only read.",
  },
  repo: {
    title: "This report needs GitHub.",
    lede: "Spool reads the repo's pull requests with your token, which only needs to read public data.",
  },
  following: {
    title: "Following needs GitHub.",
    lede: "Each repo, org or maintainer you follow is a search, and checking them needs more searches than GitHub allows a guest, so Spool needs a read-only token.",
  },
};

/* On the Bay a username is the main way in and the token comes last. Every other page here needs the token. */
export function ConnectPanel({ what = "board" }: { what?: keyof typeof COPY }) {
  const { followPrograms } = useSettings();
  const bay = what === "board";
  const [phase, setPhase] = useState<SignOnPhase>("idle");
  const face = phase === "checking" ? WIDE.focus : phase === "error" ? WIDE.sad : phase === "ok" ? WIDE.cheer : WIDE.sleepy;
  return (
    <div className={s.wrap}>
      {/* a guest has dates here and never changes, so there is no thread to open */}
      {bay && <TodayStrip onOpen={() => {}} />}
      <div className={s.head}>
        <PrintText value={face} length={7} style={{ fontSize: "calc(clamp(40px, 5vw, 64px) * 0.62)" }} decorative intro />
        <h1 className={s.title}>{COPY[what].title}</h1>
        <p className={s.lede}>{COPY[what].lede}</p>
        {bay && <UsernameForm />}
        <div className={s.guest}>
          <p>
            <strong>No token? Carry on as a guest.</strong> Discover, Programs and the GSoC organisations work without one, and anything you
            save stays in this browser when you connect later.
          </p>
          <div className={s.actions}>
            <Link href="/board/discover" className={bay ? s.quiet : s.primary}>
              Browse as a guest
            </Link>
            <button type="button" className={s.quiet} onClick={() => updateSettings({ demo: true })}>
              Use sample data
            </button>
          </div>
        </div>
        {bay && followPrograms.length === 0 && (
          <p className={s.dates}>
            Follow a deadline in <Link href="/board/settings">Settings</Link> and it shows here two weeks before.
          </p>
        )}
      </div>
      {bay && <h2 className={s.token}>Or load the whole board with a token</h2>}
      <SignOnForm onPhase={setPhase} />
    </div>
  );
}

/* Pages built from your own GitHub activity; guests get the connect panel in their place. */
export function GitHubOnly({ what, children }: { what: keyof typeof COPY; children: ReactNode }) {
  const { mode } = useBoard();
  if (mode === "guest") return <ConnectPanel what={what} />;
  return children;
}
