"use client";

import { FormEvent, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { updateSettings, useSettings } from "@/lib/store";
import { FIRST_LANGUAGES, SUGGESTED_TOPICS } from "@/lib/topics";
import { useInterests } from "./useInterests";
import s from "./interests.module.css";

/* The first question on Discover, for someone who has picked nothing yet. */
export function FirstLanguages({ labelledBy }: { labelledBy: string }) {
  const { interests } = useSettings();
  return (
    <div className={s.ask} role="group" aria-labelledby={labelledBy}>
      {FIRST_LANGUAGES.map((l) => {
        const on = interests.includes(l);
        return (
          <button key={l} type="button" aria-pressed={on} onClick={() => updateSettings({ interests: on ? interests.filter((x) => x !== l) : [...interests, l] })}>
            {on && <Check size={14} aria-hidden="true" />}
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function Interests({ compact = false }: { compact?: boolean }) {
  const { interests } = useSettings();
  const shown = useInterests();
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const t = raw.trim().toLowerCase().replace(/\s+/g, "-");
    if (!t || !/^[a-z0-9+#.-]{1,32}$/.test(t) || interests.includes(t)) return;
    updateSettings({ interests: [...interests, t].slice(0, 12) });
  };
  const remove = (t: string) => updateSettings({ interests: interests.filter((x) => x !== t) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add(draft);
    setDraft("");
  };

  const suggestions = SUGGESTED_TOPICS.filter((x) => !shown.includes(x)).slice(0, compact ? 6 : 10);

  return (
    <div className={s.wrap}>
      <ul className={s.list} aria-label="Your interests">
        {shown.map((t) => (
          <li key={t} data-sample={shown !== interests || undefined}>
            <span>{t}</span>
            {shown === interests && (
              <button type="button" onClick={() => remove(t)} aria-label={`Remove ${t}`}>
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
        <li className={s.add}>
          <form onSubmit={submit}>
            <label className="sr-only" htmlFor="interest-input">
              Add a language or topic
            </label>
            <input id="interest-input" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a language or topic" maxLength={32} />
            <button type="submit" aria-label="Add" disabled={!draft.trim()}>
              <Plus size={15} aria-hidden="true" />
            </button>
          </form>
        </li>
      </ul>
      {suggestions.length > 0 && (
        <div className={s.suggest}>
          <span>Try</span>
          {suggestions.map((t) => (
            <button key={t} type="button" onClick={() => add(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      <p className={s.hint}>Languages search by repo language; anything else searches GitHub topics.</p>
    </div>
  );
}
