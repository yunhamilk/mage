// Private calendar links (.ics), e.g. Google Calendar's "Secret address in iCal format".
// Only the desktop app can download these: web pages are blocked from reading them.
import type { CalendarEvent } from "./types.ts";
import { desktopBridge } from "../../engine/desktopStorage.ts";
import { notebook } from "../../engine/workspace.ts";

export interface CalendarLink {
  id: string;
  name: string;
  url: string;
  color: string;
}

export const linksSupported = () => desktopBridge() !== null;

export function calendarLinks(): CalendarLink[] {
  try {
    return notebook().getSetting<CalendarLink[]>("calendar.links") ?? [];
  } catch {
    return [];
  }
}

export function setCalendarLinks(links: CalendarLink[]) {
  notebook().setSetting("calendar.links", links);
}

/** Filled in by the desktop app step (ICS download + parsing). */
export async function linkEvents(_timeMin: string, _timeMax: string): Promise<CalendarEvent[]> {
  return [];
}
