// Google Calendar on the website: "Sign in with Google" runs in the page itself, and events are
// read straight from Google into this browser. No server is involved.
//
// Needs VITE_GOOGLE_CLIENT_ID (a free OAuth "Web application" client; see README).
// Google's sign-in gives an access pass that lasts one hour; after that, one click reconnects.
import type { CalendarEvent } from "./types.ts";
import { notebook } from "../../engine/workspace.ts";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
// Separate sign-ins: reading your calendar, (for sync) the files this app makes in your Drive, and
// (for cells in pages) reading your sheets.
export type GooglePurpose = "calendar" | "drive" | "sheets";
const SCOPES: Record<GooglePurpose, string> = {
  calendar: "https://www.googleapis.com/auth/calendar.readonly",
  // drive.file: only files this app created. It can't see anything else in your Drive.
  drive: "https://www.googleapis.com/auth/drive.file",
  // Read-only: cells shown in pages from your own (private) sheets. It can't change any sheet.
  sheets: "https://www.googleapis.com/auth/spreadsheets.readonly",
};
const TOKEN_KEY = "notebook.google.token";
const keyFor = (p: GooglePurpose) => (p === "calendar" ? TOKEN_KEY : `${TOKEN_KEY}.${p}`);

interface Token {
  access: string;
  expires: number;
}

interface TokenClient {
  requestAccessToken(o?: { prompt?: string }): void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(o: {
            client_id: string;
            scope: string;
            callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void;
            error_callback?: (e: { type: string }) => void;
          }): TokenClient;
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

export const googleConfigured = () => Boolean(CLIENT_ID);
const offline = () => {
  try {
    return notebook().getSetting<boolean>("privacy.offline") === true;
  } catch {
    return false;
  }
};

function readToken(purpose: GooglePurpose = "calendar"): Token | null {
  try {
    const t = JSON.parse(localStorage.getItem(keyFor(purpose)) ?? "null") as Token | null;
    return t?.access ? t : null;
  } catch {
    return null;
  }
}
function writeToken(t: Token | null, purpose: GooglePurpose = "calendar") {
  try {
    if (t) localStorage.setItem(keyFor(purpose), JSON.stringify(t));
    else localStorage.removeItem(keyFor(purpose));
  } catch {
    /* ignore */
  }
}

/** "connected", "expired" (was connected; needs one click), or "disconnected". */
export function googleState(purpose: GooglePurpose = "calendar"): "connected" | "expired" | "disconnected" {
  const t = readToken(purpose);
  if (!t) return "disconnected";
  return t.expires > Date.now() ? "connected" : "expired";
}

let gisLoading: Promise<void> | null = null;
function loadGis(): Promise<void> {
  gisLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisLoading = null;
      reject(new Error("Couldn't load Google sign-in. Are you online?"));
    };
    document.head.appendChild(s);
  });
  return gisLoading;
}

/** Opens Google's sign-in window. Call from a click. */
export async function connectGoogle(purpose: GooglePurpose = "calendar"): Promise<void> {
  if (offline()) throw new Error("Offline mode is on (Settings), so the app won't connect to Google.");
  if (!CLIENT_ID) throw new Error("Google sign-in isn't set up in this copy of the app.");
  await loadGis();
  const again = readToken(purpose) !== null;
  await new Promise<void>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES[purpose],
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error ?? "Sign-in was cancelled"));
        writeToken({ access: r.access_token, expires: Date.now() + (r.expires_in ?? 3600) * 1000 - 60_000 }, purpose);
        resolve();
      },
      error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "Sign-in was cancelled" : e.type)),
    });
    // Someone who already said yes once doesn't need to see the permission screen again.
    client.requestAccessToken({ prompt: again ? "" : "consent" });
  });
}

export async function disconnectGoogle(purpose: GooglePurpose = "calendar") {
  const t = readToken(purpose);
  writeToken(null, purpose);
  if (t && window.google) window.google.accounts.oauth2.revoke(t.access);
}

/** A still-valid sign-in pass for Google, or null (then one click on "Reconnect" is needed). */
export function googleAccessToken(purpose: GooglePurpose): string | null {
  const t = readToken(purpose);
  return t && t.expires > Date.now() ? t.access : null;
}

export function markGoogleExpired(purpose: GooglePurpose) {
  const t = readToken(purpose);
  if (t) writeToken({ ...t, expires: 0 }, purpose);
}

async function gapi<T>(path: string): Promise<T> {
  const t = readToken();
  if (!t || t.expires <= Date.now()) throw new Error("expired");
  const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    headers: { Authorization: `Bearer ${t.access}` },
  });
  if (res.status === 401) {
    writeToken({ ...t, expires: 0 });
    throw new Error("expired");
  }
  if (!res.ok) throw new Error(`Google Calendar error ${res.status}`);
  return (await res.json()) as T;
}

export interface GoogleCalendarInfo {
  id: string;
  name: string;
  color: string;
  primary: boolean;
}

export async function googleCalendars(): Promise<GoogleCalendarInfo[]> {
  const list = await gapi<{ items: { id: string; summary: string; backgroundColor: string; primary?: boolean }[] }>(
    "/users/me/calendarList",
  );
  return list.items.map((c) => ({ id: c.id, name: c.summary, color: c.backgroundColor, primary: Boolean(c.primary) }));
}

/** Events from the chosen calendars (just your main one unless you pick others in Settings). */
export async function googleEvents(timeMin: string, timeMax: string, chosen: string[] | null): Promise<CalendarEvent[]> {
  const cals = await googleCalendars();
  const use = cals.filter((c) => (chosen ? chosen.includes(c.id) : c.primary));
  const out: CalendarEvent[] = [];
  await Promise.all(
    use.map(async (cal) => {
      const q = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
      const data = await gapi<{
        items: {
          id: string;
          summary?: string;
          status?: string;
          htmlLink: string;
          start: { date?: string; dateTime?: string };
          end: { date?: string; dateTime?: string };
        }[];
      }>(`/calendars/${encodeURIComponent(cal.id)}/events?${q}`);
      for (const ev of data.items) {
        if (ev.status === "cancelled") continue;
        out.push({
          id: `g:${cal.id}:${ev.id}`,
          title: ev.summary ?? "(No title)",
          start: ev.start.date ?? ev.start.dateTime ?? "",
          end: ev.end.date ?? ev.end.dateTime ?? "",
          allDay: Boolean(ev.start.date),
          color: cal.color,
          link: ev.htmlLink,
          source: cal.name,
        });
      }
    }),
  );
  return out;
}
