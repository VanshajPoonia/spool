"use client";

import { type FormEvent, useId, useState } from "react";
import { StripButton } from "@/components/kit/Kit";
import { parseLogin } from "@/lib/github";
import s from "./moves.module.css";

type Props = { label?: string; initial?: string; initialError?: string; quiet?: boolean; onAsk?: (login: string) => void };

/* Next answers a Back press only for entries it made itself, and pushState goes through it where a hash link doesn't. */
function goTo(login: string) {
  const to = `/moves#${login}`;
  // A full load, because the browser drops what follows the # before it asks Spool for the page.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (window.location.pathname !== "/moves") return window.location.assign(to);
  if (window.location.hash === `#${login}`) return;
  window.history.pushState(null, "", to);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/* The field has no name, so the browser can't put the username in a request to Spool even before the script loads. */
export function UsernameForm({ label = "Your GitHub username", initial = "", initialError = "", quiet = false, onAsk }: Props) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState(initialError);

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseLogin(value);
    if ("error" in parsed) return setError(parsed.error);
    onAsk?.(parsed.login);
    goTo(parsed.login);
  }

  return (
    <form className={s.form} onSubmit={submit} noValidate>
      <label htmlFor={id} className={s.label}>
        {label}
      </label>
      <div className={s.row}>
        <input
          id={id}
          className={s.input}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
          placeholder="your-username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={`${id}-help ${id}-error`}
        />
        <StripButton type="submit" variant={quiet ? "quiet" : "primary"}>
          Show my three moves
        </StripButton>
      </div>
      <p id={`${id}-help`} className={s.help}>
        No token and no account. Your browser asks GitHub for public data, and Spool never sees the name.
      </p>
      <p id={`${id}-error`} className={s.error} role="alert">
        {error}
      </p>
    </form>
  );
}
