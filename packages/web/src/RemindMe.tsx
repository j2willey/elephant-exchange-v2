/**
 * "Remind me": a calendar file with the three tips at the right moments, for a Host who reads them weeks ahead and
 * means to remember. Before a Game exists: a reminder to set it up a few days before the party, and one on the day
 * to open check-in as people arrive. On a Game made for later: the day's one, with the Game's link. Made in the
 * browser; nothing is sent anywhere.
 */
import { useId, useState } from "react";

/** How many days before the party the "set it up" reminder lands. */
export const SET_UP_DAYS_AHEAD = 5;

const pad = (n: number) => String(n).padStart(2, "0");
/** A date as YYYY-MM-DD, in the browser's own time zone. */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const compact = (day: string) => day.replaceAll("-", "");

/** RFC 5545 text: backslashes, commas, semicolons and newlines escaped. */
const text = (s: string) => s.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\n/g, "\\n");
/** RFC 5545 lines are at most 75 octets; longer ones continue on the next line after a space. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let part = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(part);
      part = "";
      size = 0;
    }
    part += ch;
    size += n;
  }
  parts.push(part);
  return parts.join("\r\n ");
}

interface Reminder {
  day: string;
  summary: string;
  description: string;
}

function setUpReminder(origin: string): string {
  return [
    "Three tips that make the swap go well:",
    "1. Set up the Game ahead of time: choose \"Later\", add When & where, and paste in the guest list.",
    "2. Send the link, so guests who'd like to can sign up ahead.",
    "3. Optional: pick up 2 to 5 extra gifts.",
    "",
    `Create the Game: ${origin}/login?host`,
  ].join("\n");
}

function onTheDay(link: string): string {
  return [
    "1. Open check-in as people arrive: everyone who signed up confirms they brought their gift.",
    "2. Start game when the swap begins. Only those checked in are called.",
    "",
    link,
  ].join("\n");
}

/** The calendar file for a party on `party` (YYYY-MM-DD), made on `today`. With `game`, only the day's reminder. */
export function reminderCalendar({
  party,
  today,
  origin,
  game,
}: {
  party: string;
  today: string;
  origin: string;
  game?: { id: string; name: string } | undefined;
}): string {
  const reminders: Reminder[] = [];
  if (!game) {
    const setUp = addDays(party, -SET_UP_DAYS_AHEAD) < today ? today : addDays(party, -SET_UP_DAYS_AHEAD);
    if (setUp < party) reminders.push({ day: setUp, summary: "Set up the gift swap Game", description: setUpReminder(origin) });
  }
  reminders.push({
    day: party,
    summary: game ? `${game.name}: open check-in as people arrive` : "Gift swap: open check-in as people arrive",
    description: onTheDay(game ? `${origin}/games/${game.id}` : origin),
  });
  const stamp = `${compact(today)}T000000Z`;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Elephant Exchange//Reminders//EN", "CALSCALE:GREGORIAN"];
  reminders.forEach((r, i) => {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${compact(party)}-${game?.id ?? "new"}-${i}@elephantexchange.app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(r.day)}`,
      `DTEND;VALUE=DATE:${compact(addDays(r.day, 1))}`,
      `SUMMARY:${text(r.summary)}`,
      `DESCRIPTION:${text(r.description)}`,
      "TRANSP:TRANSPARENT",
      // 9 am on the day of an all-day event.
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:PT9H",
      `DESCRIPTION:${text(r.summary)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  });
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

function download(name: string, body: string) {
  if (typeof URL.createObjectURL !== "function") return; // tests: nothing to save to
  const url = URL.createObjectURL(new Blob([body], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The party's date, and a button that saves the reminders to the Host's calendar. */
export function RemindMe({ game }: { game?: { id: string; name: string } }) {
  const id = useId();
  const today = localDate();
  const [party, setParty] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <div className="remind-me" role="group" aria-label="Remind me">
      <label htmlFor={id}>
        <span aria-hidden="true">📅 </span>When's the party?
      </label>
      <div className="inline">
        <input
          id={id}
          type="date"
          min={today}
          value={party}
          onChange={(e) => {
            setParty(e.target.value);
            setSaved(false);
          }}
        />
        <button
          type="button"
          className="secondary"
          disabled={!party || party < today}
          onClick={() => {
            download("gift-swap-reminders.ics", reminderCalendar({ party, today, origin: window.location.origin, game }));
            setSaved(true);
          }}
        >
          Add reminders to my calendar
        </button>
      </div>
      <p className="muted hint">
        {saved
          ? "✓ Saved. Open the file to add it to your calendar."
          : game
            ? "A reminder on the day to open check-in as people arrive, with this Game's link."
            : `A reminder ${SET_UP_DAYS_AHEAD} days before to set up the Game, and one on the day to open check-in.`}
      </p>
    </div>
  );
}
