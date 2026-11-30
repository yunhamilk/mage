// Private calendar links (.ics), e.g. Google Calendar's "Secret address in iCal format".
// Only the desktop app can download these: web pages are blocked from reading them.
import type { CalendarEvent } from "./types.ts";
import { eventsBetween } from "./ics.ts";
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

// Downloaded calendars are reused for 10 minutes so flipping between months stays quick.
const downloads = new Map<string, { at: number; text: Promise<string> }>();
function download(url: string): Promise<string> {
  const hit = downloads.get(url);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.text;
  const text = desktopBridge()!.fetchText(url);
  text.catch(() => downloads.delete(url));
  downloads.set(url, { at: Date.now(), text });
  return text;
}

/** Events from every calendar link between two moments (ISO strings). */
export async function linkEvents(timeMin: string, timeMax: string): Promise<CalendarEvent[]> {
  if (!linksSupported() || notebook().getSetting<boolean>("privacy.offline") === true) return [];
  const from = new Date(timeMin).getTime();
  const to = new Date(timeMax).getTime();
  const lists = await Promise.all(
    calendarLinks().map(async (link) =>
      eventsBetween(await download(link.url), from, to).map(
        (e): CalendarEvent => ({
          id: `ics:${link.id}:${e.uid}:${e.start}`,
          title: e.title,
          start: typeof e.start === "number" ? new Date(e.start).toISOString() : e.start,
          end: typeof e.end === "number" ? new Date(e.end).toISOString() : e.end,
          allDay: e.allDay,
          color: link.color,
          source: link.name,
        }),
      ),
    ),
  );
  return lists.flat();
}
