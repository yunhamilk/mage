// Collects calendar events from every connected source for the Home page and calendar views:
//   - Google Calendar via "Sign in with Google" (website)
//   - private calendar links (.ics) (desktop app)
import { useEffect, useState, useSyncExternalStore } from "react";
import type { CalendarEvent } from "../lib/calendar/types.ts";
import { googleConfigured, googleEvents, googleState } from "../lib/calendar/google.ts";
import { calendarLinks, linkEvents } from "../lib/calendar/links.ts";
import { addDays, dayOf, parseDay, toDay } from "../lib/dates.ts";
import { notebook } from "../engine/workspace.ts";

export type { CalendarEvent };

let version = 0;
const listeners = new Set<() => void>();
const cache = new Map<string, Promise<{ events: CalendarEvent[]; errors: string[] }>>();

/** Call after connecting, disconnecting or changing which calendars show. */
export function refreshCalendars() {
  version++;
  cache.clear();
  listeners.forEach((l) => l());
}
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** Settings → Offline mode: the app never connects to the internet (no calendar downloads, no sign-in). */
export function offlineMode(): boolean {
  try {
    return notebook().getSetting<boolean>("privacy.offline") === true;
  } catch {
    return false;
  }
}

export function useCalendarStatus() {
  useSyncExternalStore(subscribe, () => version);
  if (offlineMode()) return { google: "unavailable" as const, links: 0, any: false };
  const google = googleConfigured() ? googleState() : "unavailable";
  const links = calendarLinks().length;
  return { google, links, any: google === "connected" || google === "expired" || links > 0 };
}

function load(startDay: string, endDay: string) {
  const key = `${version}|${startDay}|${endDay}`;
  if (!cache.has(key)) {
    const timeMin = parseDay(startDay).toISOString();
    const timeMax = parseDay(addDays(endDay, 1)).toISOString();
    const errors: string[] = [];
    const jobs: Promise<CalendarEvent[]>[] = [];
    if (googleConfigured() && googleState() !== "disconnected") {
      const chosen = notebook().getSetting<string[]>("google.calendars");
      jobs.push(
        googleEvents(timeMin, timeMax, chosen).catch((e: Error) => {
          errors.push(
            e.message === "expired"
              ? "Google Calendar needs reconnecting (Settings)."
              : "Couldn't load Google Calendar events.",
          );
          return [];
        }),
      );
    }
    jobs.push(
      linkEvents(timeMin, timeMax).catch(() => {
        errors.push("Couldn't load a calendar link.");
        return [];
      }),
    );
    const p = Promise.all(jobs).then((lists) => ({ events: lists.flat(), errors }));
    p.then(({ errors }) => errors.length && cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key)!;
}

/** Events between two days (inclusive) from every connected calendar. */
export function useCalendarEvents(startDay: string, endDay: string, enabled = true) {
  const status = useCalendarStatus();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const v = useSyncExternalStore(subscribe, () => version);

  useEffect(() => {
    if (!enabled || !status.any) {
      setEvents([]);
      setError(null);
      return;
    }
    let live = true;
    load(startDay, endDay).then((r) => {
      if (!live) return;
      setEvents(r.events);
      setError(r.errors[0] ?? null);
    });
    return () => {
      live = false;
    };
  }, [enabled, status.any, startDay, endDay, v]);

  return { events, error, connected: status.any };
}

/** The local days an event covers (all-day end dates are the day after, like Google's). */
export function eventDays(e: CalendarEvent): string[] {
  const start = e.allDay ? e.start : toDay(new Date(e.start));
  let end = e.allDay ? addDays(e.end || e.start, -1) : toDay(new Date(e.end || e.start));
  if (!e.allDay && e.end) {
    const ends = new Date(e.end);
    // A timed event ending exactly at midnight doesn't really touch the next day.
    if (ends.getHours() === 0 && ends.getMinutes() === 0 && end > start) end = addDays(end, -1);
  }
  if (end < start) end = start;
  const days: string[] = [];
  for (let d = dayOf(start); d <= end && days.length < 62; d = addDays(d, 1)) days.push(d);
  return days;
}

export function eventTime(e: CalendarEvent): string | null {
  if (e.allDay) return null;
  return new Date(e.start).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
