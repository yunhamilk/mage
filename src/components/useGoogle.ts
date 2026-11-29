// Loads Google Calendar connection status and events (through our server).
import { useEffect, useState } from "react";
import { google, type GoogleEvent, type GoogleStatus } from "../lib/api.ts";
import { addDays, dayOf, parseDay, toDay } from "../lib/dates.ts";

let statusCache: Promise<GoogleStatus> | null = null;
const eventCache = new Map<string, Promise<GoogleEvent[]>>();

export function refreshGoogle() {
  statusCache = null;
  eventCache.clear();
}

export function useGoogleStatus() {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  useEffect(() => {
    statusCache ??= google.status();
    let live = true;
    statusCache.then((s) => live && setStatus(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return status;
}

/** Events between two days (inclusive), or [] when not connected. */
export function useGoogleEvents(startDay: string, endDay: string, enabled = true) {
  const status = useGoogleStatus();
  const [events, setEvents] = useState<GoogleEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const on = enabled && Boolean(status?.connected);

  useEffect(() => {
    if (!on) {
      setEvents([]);
      return;
    }
    const key = `${startDay}|${endDay}`;
    if (!eventCache.has(key)) {
      const timeMin = parseDay(startDay).toISOString();
      const timeMax = parseDay(addDays(endDay, 1)).toISOString();
      const p = google.events(timeMin, timeMax);
      p.catch(() => eventCache.delete(key));
      eventCache.set(key, p);
    }
    let live = true;
    eventCache
      .get(key)!
      .then((e) => {
        if (!live) return;
        setEvents(e);
        setError(null);
      })
      .catch((e: Error & { status?: number }) => {
        if (!live) return;
        setError(e.status === 401 ? "Google Calendar disconnected. Reconnect in Settings." : "Couldn't load Google Calendar events.");
      });
    return () => {
      live = false;
    };
  }, [on, startDay, endDay]);

  return { events, error, connected: Boolean(status?.connected) };
}

/** The local days an event covers (all-day end dates are exclusive in Google). */
export function eventDays(e: GoogleEvent): string[] {
  const start = e.allDay ? e.start : toDay(new Date(e.start));
  let end = e.allDay ? addDays(e.end, -1) : toDay(new Date(e.end));
  // A timed event ending exactly at midnight doesn't really touch the next day.
  if (!e.allDay) {
    const ends = new Date(e.end);
    if (ends.getHours() === 0 && ends.getMinutes() === 0 && end > start) end = addDays(end, -1);
  }
  if (end < start) end = start;
  const days: string[] = [];
  for (let d = dayOf(start); d <= end && days.length < 62; d = addDays(d, 1)) days.push(d);
  return days;
}

export function eventTime(e: GoogleEvent): string | null {
  if (e.allDay) return null;
  return new Date(e.start).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
