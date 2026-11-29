// Small wrapper around fetch for talking to the server in server/app.ts.
import type { NewPage, PageMeta, PagePatch } from "./types.ts";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const res = await fetch(url, {
    method,
    headers: text === undefined ? undefined : { "Content-Type": "application/json" },
    body: text,
    // Lets a last-second save finish even if you close the tab (browsers cap this at 64 KB).
    keepalive: text !== undefined && text.length < 60_000,
  });
  if (!res.ok) {
    const err = new Error(`${method} ${url} failed (${res.status})`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return res.json() as Promise<T>;
}

export const api = {
  listPages: () => req<PageMeta[]>("GET", "/api/pages"),
  createPage: (p: NewPage) => req<PageMeta>("POST", "/api/pages", p),
  updatePage: (id: string, patch: PagePatch) => req<PageMeta>("PATCH", `/api/pages/${id}`, patch),
  getContent: (id: string) => req<unknown[]>("GET", `/api/pages/${id}/content`),
  setContent: (id: string, content: unknown[]) =>
    req<{ ok: true }>("PUT", `/api/pages/${id}/content`, content),
  trash: (id: string) => req<{ ids: string[] }>("POST", `/api/pages/${id}/trash`),
  restore: (id: string) => req<{ ids: string[] }>("POST", `/api/pages/${id}/restore`),
  purge: (id: string) => req<{ ids: string[] }>("DELETE", `/api/pages/${id}`),
  importPages: (pages: NewPage[]) => req<{ count: number }>("POST", "/api/import", { pages }),
  search: (q: string) =>
    req<{ id: string; snippet: string }[]>("GET", `/api/search?q=${encodeURIComponent(q)}`),

  async upload(file: File): Promise<string> {
    const res = await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!res.ok) throw new Error("Upload failed");
    return ((await res.json()) as { url: string }).url;
  },
};

export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  clientId: string;
  redirectUri: string;
}

export interface GoogleCalendar {
  id: string;
  name: string;
  color: string;
  primary: boolean;
  selected: boolean;
}

export interface GoogleEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  color: string;
  link: string;
}

export const google = {
  status: () => req<GoogleStatus>("GET", "/api/google/status"),
  saveConfig: (clientId: string, clientSecret: string) =>
    req<{ ok: true }>("PUT", "/api/google/config", { clientId, clientSecret }),
  disconnect: () => req<{ ok: true }>("POST", "/api/google/disconnect"),
  calendars: () => req<GoogleCalendar[]>("GET", "/api/google/calendars"),
  setCalendars: (ids: string[]) => req<{ ok: true }>("PUT", "/api/google/calendars", { ids }),
  events: (timeMin: string, timeMax: string) =>
    req<GoogleEvent[]>(
      "GET",
      `/api/google/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`,
    ),
};
