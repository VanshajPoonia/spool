import assert from "node:assert/strict";
import { test } from "node:test";
import { movesReminder } from "../src/lib/ics";

const ME = "sample-dev";
/* Clock time where the visitor is, whatever zone the tests run in. December 22 2026 is a Tuesday. */
const local = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);
const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const line = (ics: string, name: string) => unfold(ics).split("\r\n").find((l) => l.startsWith(`${name}:`));

test("the reminder starts on the next weekday and repeats Monday to Friday by the clock", () => {
  const starts = (day: number) => line(movesReminder(ME, 9, local(day, 20)), "DTSTART");
  assert.equal(starts(25), "DTSTART:20261228T090000", "Friday evening starts on Monday");
  assert.equal(starts(26), "DTSTART:20261228T090000");
  assert.equal(starts(27), "DTSTART:20261228T090000");
  assert.equal(starts(28), "DTSTART:20261229T090000");
  assert.equal(starts(31), "DTSTART:20270101T090000");
  assert.equal(line(movesReminder(ME, 9, local(22)), "RRULE"), "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
});

test("the file holds the link and an ID that stays the same when saved again", () => {
  const ics = movesReminder("Sample-Dev", 9, local(22));
  assert.equal(line(ics, "URL"), "URL:https://spool.vanshajpoonia.com/moves#Sample-Dev");
  assert.equal(line(ics, "DESCRIPTION"), "DESCRIPTION:https://spool.vanshajpoonia.com/moves#Sample-Dev");
  assert.match(line(ics, "DTSTAMP")!, /^DTSTAMP:\d{8}T\d{6}Z$/);
  assert.equal(line(ics, "UID"), "UID:moves-sample-dev@spool.vanshajpoonia.com");
  assert.equal(line(movesReminder("sample-dev", 9, local(29)), "UID"), line(ics, "UID"));
});

test("lines end in CRLF and stay within 75 octets, even with the longest username", () => {
  const long = "a".repeat(39);
  const ics = movesReminder(long, 9, local(22));
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!ics.replace(/\r\n/g, "").includes("\n"));
  for (const l of ics.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75, l);
  assert.equal(line(ics, "URL"), `URL:https://spool.vanshajpoonia.com/moves#${long}`);
});

test("it rings at nine and leaves the hour free for other people to book", () => {
  const ics = movesReminder("sample-dev", 9, new Date(2026, 11, 22, 10));
  assert.match(ics, /\r\nTRANSP:TRANSPARENT\r\n/);
  assert.match(ics, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Three moves on GitHub\r\nTRIGGER:PT0M\r\nEND:VALARM\r\nEND:VEVENT/);
});
