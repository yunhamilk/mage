// Google Calendar connection. The server keeps the Google login (refresh token) in the
// SQLite settings table so you stay connected; the browser never sees your secrets.
import { randomUUID } from "node:crypto";
import type { Express, Request } from "express";
import type { Db } from "./db.ts";

const SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const K = {
  clientId: "google.clientId",
  clientSecret: "google.clientSecret",
  refreshToken: "google.refreshToken",
  accessToken: "google.accessToken",
  accessExpires: "google.accessExpires",
  calendars: "google.calendars",
  email: "google.email",
  state: "google.state",
};

export interface CalendarEvent {
  id: string;
  title: string;
  start: string; // "2026-12-01" (all-day) or an ISO date-time
  end: string;
  allDay: boolean;
  color: string;
  link: string;
}

function redirectUri(req: Request) {
  return `${req.protocol}://${req.get("host")}/api/google/callback`;
}

export function registerGoogle(app: Express, db: Db) {
  const get = (k: string) => db.getSettings()[k] ?? null;

  async function tokenRequest(body: Record<string, string>) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
    });
    const json = (await res.json()) as Record<string, string | number>;
    if (!res.ok) throw new Error(String(json.error_description ?? json.error ?? res.status));
    return json;
  }

  function saveAccess(json: Record<string, string | number>) {
    db.setSetting(K.accessToken, String(json.access_token));
    db.setSetting(K.accessExpires, String(Date.now() + Number(json.expires_in) * 1000 - 60_000));
    if (json.refresh_token) db.setSetting(K.refreshToken, String(json.refresh_token));
  }

  async function accessToken(): Promise<string> {
    const s = db.getSettings();
    if (s[K.accessToken] && Number(s[K.accessExpires]) > Date.now()) return s[K.accessToken];
    if (!s[K.refreshToken]) throw new Error("not_connected");
    try {
      saveAccess(
        await tokenRequest({
          client_id: s[K.clientId],
          client_secret: s[K.clientSecret],
          refresh_token: s[K.refreshToken],
          grant_type: "refresh_token",
        }),
      );
    } catch (e) {
      // Google said the login is no longer valid: forget it so the app asks to reconnect.
      db.setSetting(K.refreshToken, null);
      throw new Error("not_connected", { cause: e });
    }
    return get(K.accessToken)!;
  }

  async function gapi<T>(path: string): Promise<T> {
    const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
      headers: { Authorization: `Bearer ${await accessToken()}` },
    });
    if (!res.ok) throw new Error(`Google Calendar error ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  }

  const fail = (res: import("express").Response, e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(msg === "not_connected" ? 401 : 502).json({ error: msg });
  };

  app.get("/api/google/status", (req, res) => {
    const s = db.getSettings();
    res.json({
      configured: Boolean(s[K.clientId] && s[K.clientSecret]),
      connected: Boolean(s[K.refreshToken]),
      email: s[K.email] ?? null,
      clientId: s[K.clientId] ?? "",
      redirectUri: redirectUri(req),
    });
  });

  app.put("/api/google/config", (req, res) => {
    const { clientId, clientSecret } = req.body ?? {};
    if (typeof clientId === "string") db.setSetting(K.clientId, clientId.trim() || null);
    if (typeof clientSecret === "string" && clientSecret.trim())
      db.setSetting(K.clientSecret, clientSecret.trim());
    res.json({ ok: true });
  });

  app.get("/api/google/auth", (req, res) => {
    const clientId = get(K.clientId);
    if (!clientId) return res.redirect("/#/settings");
    const state = randomUUID();
    db.setSetting(K.state, state);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri(req),
      response_type: "code",
      scope: SCOPE,
      access_type: "offline",
      prompt: "consent",
      state,
    }).toString();
    res.redirect(url.toString());
  });

  app.get("/api/google/callback", async (req, res) => {
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error || !code || state !== get(K.state)) {
      return res.redirect(`/#/settings?google=${encodeURIComponent(error ?? "failed")}`);
    }
    try {
      saveAccess(
        await tokenRequest({
          code,
          client_id: get(K.clientId)!,
          client_secret: get(K.clientSecret)!,
          redirect_uri: redirectUri(req),
          grant_type: "authorization_code",
        }),
      );
      const primary = await gapi<{ id: string }>("/calendars/primary");
      db.setSetting(K.email, primary.id);
      res.redirect("/#/settings?google=connected");
    } catch (e) {
      res.redirect(`/#/settings?google=${encodeURIComponent(String(e))}`);
    }
  });

  app.post("/api/google/disconnect", async (_req, res) => {
    const token = get(K.refreshToken);
    if (token) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: "POST",
      }).catch(() => {});
    }
    for (const k of [K.refreshToken, K.accessToken, K.accessExpires, K.email]) db.setSetting(k, null);
    res.json({ ok: true });
  });

  const selectedIds = (): string[] => {
    const raw = get(K.calendars);
    return raw ? JSON.parse(raw) : ["primary"];
  };

  app.get("/api/google/calendars", async (_req, res) => {
    try {
      const list = await gapi<{
        items: { id: string; summary: string; backgroundColor: string; primary?: boolean }[];
      }>("/users/me/calendarList");
      const sel = selectedIds();
      res.json(
        list.items.map((c) => ({
          id: c.id,
          name: c.summary,
          color: c.backgroundColor,
          primary: Boolean(c.primary),
          selected: sel.includes(c.id) || (Boolean(c.primary) && sel.includes("primary")),
        })),
      );
    } catch (e) {
      fail(res, e);
    }
  });

  app.put("/api/google/calendars", (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids)) return res.status(400).json({ error: "Expected ids" });
    db.setSetting(K.calendars, JSON.stringify(ids.map(String)));
    res.json({ ok: true });
  });

  app.get("/api/google/events", async (req, res) => {
    const { timeMin, timeMax } = req.query as Record<string, string>;
    if (!timeMin || !timeMax) return res.status(400).json({ error: "timeMin and timeMax required" });
    try {
      const list = await gapi<{ items: { id: string; backgroundColor: string }[] }>(
        "/users/me/calendarList",
      );
      const colors = new Map(list.items.map((c) => [c.id, c.backgroundColor]));
      const sel = selectedIds();
      const ids = sel.includes("primary")
        ? [...sel.filter((x) => x !== "primary"), "primary"]
        : sel;
      const events: CalendarEvent[] = [];
      await Promise.all(
        ids.map(async (cal) => {
          const q = new URLSearchParams({
            timeMin,
            timeMax,
            singleEvents: "true",
            orderBy: "startTime",
            maxResults: "250",
          });
          const data = await gapi<{
            items: {
              id: string;
              summary?: string;
              status?: string;
              htmlLink: string;
              start: { date?: string; dateTime?: string };
              end: { date?: string; dateTime?: string };
            }[];
          }>(`/calendars/${encodeURIComponent(cal)}/events?${q}`);
          const color =
            colors.get(cal) ??
            list.items.find((c) => (c as { primary?: boolean }).primary)?.backgroundColor ??
            "#4285f4";
          for (const ev of data.items) {
            if (ev.status === "cancelled") continue;
            events.push({
              id: `${cal}:${ev.id}`,
              title: ev.summary ?? "(No title)",
              start: ev.start.date ?? ev.start.dateTime ?? "",
              end: ev.end.date ?? ev.end.dateTime ?? "",
              allDay: Boolean(ev.start.date),
              color,
              link: ev.htmlLink,
            });
          }
        }),
      );
      res.json(events);
    } catch (e) {
      fail(res, e);
    }
  });
}
