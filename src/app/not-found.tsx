import type { Metadata } from "next";
import Link from "next/link";
import { StripLink } from "@/components/kit/Kit";
import { Logo } from "@/components/kit/Logo";
import s from "@/components/moves/moves.module.css";

export const metadata: Metadata = {
  title: "Page not found · Spool",
};

export default function NotFound() {
  return (
    <main className={s.page}>
      <header className={s.top}>
        <Link href="/" className={s.brand} aria-label="Spool, home">
          <Logo />
          Spool
        </Link>
      </header>
      <section className={s.ask}>
        <h1 className={s.title}>There is no page here.</h1>
        <p className={s.lede}>The address may be old or have a typo.</p>
        <div className={s.actions}>
          <StripLink href="/">Go to the front page</StripLink>
          <StripLink href="/board/discover" variant="quiet">
            Browse as a guest
          </StripLink>
        </div>
      </section>
    </main>
  );
}
