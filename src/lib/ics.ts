import type { Deadline } from "./deadlines";
import { calendarDay } from "./program-dates";
import { SITE } from "./site";

/*
 * Calendar files made in the browser: the deadlines you follow, as all-day events on your calendar days,
 * and a weekday reminder. Re-importing updates the same events, since each keeps a stable UID.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// Lines longer than 75 octets continue on the next line after a space (RFC 5545).
function fold(line: string) {
  const out: string[] = [];
  for (let rest = line; rest.length; rest = rest.slice(out.length === 1 ? 75 : 74)) out.push((out.length ? " " : "") + rest.slice(0, out.length ? 74 : 75));
  return out.join("\r\n");
}

export function toIcs(list: Deadline[], now = Date.now()) {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Spool//Deadlines//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Spool deadlines"];
  for (const d of list) {
    const day = calendarDay(d.date);
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${d.key.replace(/[^\w:.-]/g, "-")}-${ymd(day)}@spool.vanshajpoonia.com`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(day)}`,
      `DTEND;VALUE=DATE:${ymd(next)}`,
      `SUMMARY:${esc(d.label)}`,
      ...(d.detail ? [`DESCRIPTION:${esc(d.detail)}`] : []),
      ...(d.href && !d.href.startsWith("/") ? [`URL:${d.href}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/* A weekday reminder that opens your three moves. Clock time with no zone, so it stays at that hour where you are. */
export function movesReminder(login: string, hour = 9, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  while (day.getDay() === 0 || day.getDay() === 6) day.setDate(day.getDate() + 1);
  const link = `${SITE}/moves#${login}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Spool//Three moves//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:moves-${login.toLowerCase()}@spool.vanshajpoonia.com`,
    `DTSTAMP:${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`,
    `DTSTART:${ymd(day)}T${pad(hour)}0000`,
    "DURATION:PT10M",
    "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    "SUMMARY:Three moves on GitHub",
    `DESCRIPTION:${esc(link)}`,
    // A URI, so it takes no escaping and the # stays as it is.
    `URL:${link}`,
    // Shown as free, and with its own alert because some calendars add none.
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Three moves on GitHub",
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function saveIcs(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadIcs(list: Deadline[]) {
  saveIcs(toIcs(list), "spool-deadlines.ics");
}
