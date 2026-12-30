"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Moon, Sun, Volume2, VolumeX } from "lucide-react";
import { Logo } from "@/components/kit/Logo";
import { PrintText } from "@/components/print/PrintText";
import type { Variant } from "@/lib/experiment-types";
import { FACES } from "@/lib/faces";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { usePageFace } from "./mood";
import s from "./nav.module.css";

const LINKS = (
  <>
    <a href="#how-it-works">How it works</a>
    <a href="#gsoc">GSoC</a>
    <a href="#programs">Programs</a>
    <Link href="/board?demo=1">Sample board</Link>
    <Link href="/board/discover">Browse as guest</Link>
  </>
);

/* The same links on a narrow screen, where the bar has no room for them. */
function Menu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      ref.current?.querySelector("summary")?.focus();
    };
    const shut = () => setOpen(false);
    window.addEventListener("pointerdown", press);
    window.addEventListener("keydown", esc);
    window.addEventListener("pagehide", shut);
    window.addEventListener("pageshow", shut);
    return () => {
      // Next keeps this page when they go Back and shows it again later, so leaving closes the menu too.
      shut();
      window.removeEventListener("pointerdown", press);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("pagehide", shut);
      window.removeEventListener("pageshow", shut);
    };
  }, [open]);
  return (
    <details ref={ref} className={s.menu} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Menu</summary>
      <nav aria-label="Primary" onClick={(e) => (e.target as Element).closest("a") && setOpen(false)}>
        {LINKS}
      </nav>
    </details>
  );
}

export function SiteNav({ variant }: { variant: Variant }) {
  const { face } = usePageFace();
  const prefs = usePrefs();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const light = prefs.theme === "light";

  return (
    <header className={s.nav} data-scrolled={scrolled || undefined}>
      <Link href="/" className={s.brand} aria-label="Spool, home">
        <Logo />
        <span className={s.word}>Spool</span>
        <span className={s.face}>
          <PrintText value={face ?? FACES.calm} length={5} decorative opts={{ speed: 30 }} />
        </span>
      </Link>

      <nav className={s.links} aria-label="Primary">
        {LINKS}
      </nav>

      <div className={s.end}>
        <button
          type="button"
          className={s.toggle}
          aria-pressed={light}
          onClick={() => setPrefs({ theme: light ? "dark" : "light" })}
          title={light ? "Switch to dark" : "Switch to light"}
        >
          {light ? <Moon size={16} strokeWidth={2} aria-hidden="true" /> : <Sun size={16} strokeWidth={2} aria-hidden="true" />}
          <span className="sr-only">Light theme</span>
        </button>
        <button
          type="button"
          className={`${s.toggle} ${s.sound}`}
          aria-pressed={prefs.sound}
          onClick={() => setPrefs({ sound: !prefs.sound })}
          title={prefs.sound ? "Turn sound off" : "Turn sound on"}
        >
          {prefs.sound ? <Volume2 size={16} strokeWidth={2} aria-hidden="true" /> : <VolumeX size={16} strokeWidth={2} aria-hidden="true" />}
          <span className="sr-only">Printer sound</span>
        </button>
        <span className={s.divider} aria-hidden="true" />
        {variant === "demo" ? (
          <Link href="/board?demo=1" className={s.cta}>
            <span className={s.ctaLong}>Sample board</span>
            <span className={s.ctaShort}>Sample</span>
          </Link>
        ) : (
          <a href="#connect" className={s.cta}>
            <span className={s.ctaLong}>Connect GitHub</span>
            <span className={s.ctaShort}>Connect</span>
          </a>
        )}
        <Menu />
      </div>
    </header>
  );
}
