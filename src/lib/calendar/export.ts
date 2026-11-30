// Put a task's date into a real calendar app, so the calendar reminds you (and can email you).
//   - Google Calendar: opens Google's "new event" page already filled in (no sign-in needed here)
//   - Apple Calendar / Outlook / anything else: a small .ics file with a reminder alarm
import { addDays } from "../dates.ts";

const pad = (n: number) => String(n).padStart(2, "0");
const compact = (day: string) => day.replaceAll("-", "");

function localStamp(value: string): string {
  // "2026-12-10T14:30" → "20261210T143000" (local time; the calendar uses its own time zone)
  return `${compact(value.slice(0, 10))}T${value.slice(11, 13)}${value.slice(14, 16)}00`;
}

function endOf(value: string, minutes = 60): string {
  const d = new Date(`${value.slice(0, 10)}T${value.slice(11, 16)}`);
  d.setMinutes(d.getMinutes() + minutes);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function googleCalendarUrl(title: string, value: string, details = ""): string {
  const allDay = value.length <= 10;
  const dates = allDay
    ? `${compact(value)}/${compact(addDays(value, 1))}`
    : `${localStamp(value)}/${localStamp(endOf(value))}`;
  const q = new URLSearchParams({ action: "TEMPLATE", text: title || "Untitled", dates, details });
  try {
    q.set("ctz", Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    /* ignore */
  }
  return `https://calendar.google.com/calendar/render?${q}`;
}

const escapeIcs = (s: string) => s.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** An .ics file for one event, with an alarm `remindMinutes` before (default: 1 hour / 9 AM the day before). */
export function icsFile(title: string, value: string, remindMinutes?: number): string {
  const allDay = value.length <= 10;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Notebook//EN",
    "BEGIN:VEVENT",
    `UID:${crypto.randomUUID()}@notebook`,
    `DTSTAMP:${stamp}`,
    allDay ? `DTSTART;VALUE=DATE:${compact(value)}` : `DTSTART:${localStamp(value)}`,
    allDay ? `DTEND;VALUE=DATE:${compact(addDays(value, 1))}` : `DTEND:${localStamp(endOf(value))}`,
    `SUMMARY:${escapeIcs(title || "Untitled")}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(title || "Reminder")}`,
    `TRIGGER:-PT${remindMinutes ?? (allDay ? 15 * 60 : 60)}M`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

export function downloadIcs(title: string, value: string, remindMinutes?: number) {
  const blob = new Blob([icsFile(title, value, remindMinutes)], { type: "text/calendar" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${(title || "event").replace(/[\\/:*?"<>|]/g, "")}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
