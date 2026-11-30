// Live Google Sheets cell values for pages. Each cell on screen is read once, then again every
// minute and whenever you come back to the app. The last value is remembered on this device, so
// pages show it straight away (and while offline, or in offline mode).
//
// With Google Sheets connected (Settings, website only) cells are read through the Sheets API, so
// private sheets work; otherwise through the sheet's public data link.
import { useEffect, useSyncExternalStore } from "react";
import { notebook } from "../engine/workspace.ts";
import { desktopBridge } from "../engine/desktopStorage.ts";
import { connectGoogle, googleAccessToken, googleConfigured, googleState, markGoogleExpired } from "../lib/calendar/google.ts";
import {
  SheetError,
  cellApiUrl,
  cellDataUrl,
  readApiAnswer,
  readCellAnswer,
  tabTitle,
  tabsApiUrl,
  type CellRef,
  type SheetRef,
} from "../lib/sheets.ts";

export interface CellState {
  value: string | null;
  /** When the value was last read (ms). */
  at: number | null;
  error: string | null;
  loading: boolean;
  /** Connecting (or reconnecting) Google Sheets would let this cell be read. */
  signIn: "connect" | "reconnect" | null;
}

/** Google Sheets sign-in works on the website (not in the desktop app). */
export const canConnectSheets = () => googleConfigured() && !desktopBridge();

const EVERY = 60_000;
const SAVED = "notebook.sheetCells";
const states = new Map<string, CellState>();
const listeners = new Map<string, Set<() => void>>();
const refs = new Map<string, { sheet: SheetRef; cell: CellRef }>();
const inFlight = new Map<string, Promise<void>>();

export const cellKey = (s: SheetRef, c: CellRef) => [s.id, s.gid ?? "", c.sheet ?? "", c.cell].join("|");

function loadSaved(): Record<string, [string, number]> {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? "{}") as Record<string, [string, number]>;
  } catch {
    return {};
  }
}
const saved = loadSaved();

function remember(key: string, value: string, at: number) {
  saved[key] = [value, at];
  // Keep the newest 300.
  const keys = Object.keys(saved);
  if (keys.length > 300) {
    keys.sort((a, b) => saved[a][1] - saved[b][1]);
    for (const k of keys.slice(0, keys.length - 300)) delete saved[k];
  }
  try {
    localStorage.setItem(SAVED, JSON.stringify(saved));
  } catch {
    /* ignore */
  }
}

function stateOf(key: string): CellState {
  let s = states.get(key);
  if (!s) {
    const old = saved[key];
    s = { value: old?.[0] ?? null, at: old?.[1] ?? null, error: null, loading: false, signIn: null };
    states.set(key, s);
  }
  return s;
}

function set(key: string, patch: Partial<CellState>) {
  states.set(key, { ...stateOf(key), ...patch });
  listeners.get(key)?.forEach((l) => l());
}

/** The last value read for a cell, if any (for exports). */
export function lastCellValue(sheet: SheetRef, cell: CellRef): string | null {
  return stateOf(cellKey(sheet, cell)).value;
}

async function get(url: string): Promise<{ status: number; type: string; body: string }> {
  const bridge = desktopBridge();
  if (bridge?.http) {
    // The desktop app asks Google itself (no browser rules about other websites apply).
    const r = await bridge.http(url, { method: "GET", headers: {} });
    return { status: r.status, type: "", body: new TextDecoder().decode(r.body) };
  }
  const r = await fetch(url, { credentials: "omit", cache: "no-store" });
  return { status: r.status, type: r.headers.get("content-type") ?? "", body: await r.text() };
}

// Through the Sheets API, with the Google Sheets sign-in.
async function apiGet(url: string, token: string): Promise<{ status: number; body: string }> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  return { status: r.status, body: await r.text() };
}

// A link to a tab ("#gid=7") names it by number; the API wants its title.
const tabTitles = new Map<string, Promise<string | undefined>>();
async function titleOf(sheet: SheetRef, token: string): Promise<string | undefined> {
  if (!sheet.gid) return undefined;
  const k = `${sheet.id}|${sheet.gid}`;
  if (!tabTitles.has(k))
    tabTitles.set(
      k,
      apiGet(tabsApiUrl(sheet), token)
        .then((r) => (r.status === 200 ? tabTitle(r.body, sheet.gid!) : undefined))
        .catch(() => undefined),
    );
  const title = await tabTitles.get(k);
  if (title === undefined) tabTitles.delete(k); // ask again next time
  return title;
}

async function readCell(sheet: SheetRef, cell: CellRef): Promise<string> {
  const token = desktopBridge() ? null : googleAccessToken("sheets");
  if (token) {
    try {
      const title = cell.sheet ? undefined : await titleOf(sheet, token);
      const r = await apiGet(cellApiUrl(sheet, cell, title), token);
      return readApiAnswer(r.status, r.body);
    } catch (e) {
      if (!(e instanceof SheetError && e.code === "signed-out")) throw e;
      markGoogleExpired("sheets"); // then try the public link below
    }
  }
  const r = await get(cellDataUrl(sheet, cell));
  return readCellAnswer(r.status, r.type, r.body);
}

/** Reads a cell from Google now (one request at a time per cell). */
export function refreshCell(sheet: SheetRef, cell: CellRef): Promise<void> {
  const key = cellKey(sheet, cell);
  refs.set(key, { sheet, cell });
  const running = inFlight.get(key);
  if (running) return running;
  if (notebook().getSetting<boolean>("privacy.offline") === true) {
    set(key, { loading: false, error: stateOf(key).value === null ? "Offline mode is on (Settings), so sheets aren't read." : null });
    return Promise.resolve();
  }
  set(key, { loading: true });
  const p = (async () => {
    try {
      const value = await readCell(sheet, cell);
      const at = Date.now();
      remember(key, value, at);
      set(key, { value, at, error: null, loading: false, signIn: null });
    } catch (e) {
      const offlineNow = navigator.onLine === false;
      // A private sheet's public link sends the browser to Google's sign-in, which shows up as a
      // failed request rather than an answer.
      const notShared = e instanceof SheetError ? e.code === "not-shared" : !offlineNow;
      const signIn = notShared && canConnectSheets() ? (googleState("sheets") === "expired" ? "reconnect" : "connect") : null;
      const message =
        signIn === "reconnect"
          ? "Your Google Sheets sign-in ran out. Click Reconnect."
          : signIn === "connect"
            ? 'This sheet isn\'t shared publicly. Connect Google Sheets to show cells from your own sheets, or share it as "Anyone with the link".'
            : e instanceof SheetError
              ? e.message
              : offlineNow
                ? "You're offline. The last value read is shown."
                : 'Couldn\'t read the sheet. Check it\'s shared as "Anyone with the link" (Share → General access).';
      set(key, { error: message, loading: false, signIn });
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, p);
  return p;
}

/** Connects (or reconnects) Google Sheets, then reads every cell on screen again. Call from a click. */
export async function connectSheets(): Promise<void> {
  await connectGoogle("sheets");
  tabTitles.clear();
  refreshAll();
}

// One timer for every cell on screen.
let timer: ReturnType<typeof setInterval> | null = null;
let lastFocus = 0;
function refreshAll() {
  for (const key of listeners.keys()) {
    const r = refs.get(key);
    if (r) void refreshCell(r.sheet, r.cell);
  }
}
function onFocus() {
  if (Date.now() - lastFocus < 10_000) return;
  lastFocus = Date.now();
  refreshAll();
}
function startTimer() {
  if (timer) return;
  timer = setInterval(refreshAll, EVERY);
  window.addEventListener("focus", onFocus);
}
function stopTimerIfIdle() {
  if (listeners.size || !timer) return;
  clearInterval(timer);
  timer = null;
  window.removeEventListener("focus", onFocus);
}

/** A cell's value, kept up to date while it's on screen. */
export function useSheetCell(sheet: SheetRef | null, cell: CellRef | null): CellState {
  const key = sheet && cell ? cellKey(sheet, cell) : "";
  const state = useSyncExternalStore(
    (cb) => {
      if (!key) return () => {};
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(cb);
      return () => {
        set!.delete(cb);
        if (!set!.size) listeners.delete(key);
        stopTimerIfIdle();
      };
    },
    () => (key ? stateOf(key) : EMPTY),
  );
  useEffect(() => {
    if (!sheet || !cell) return;
    refs.set(key, { sheet, cell });
    startTimer();
    const s = stateOf(key);
    // Read it now unless it was read in the last few seconds (e.g. the same cell twice on a page).
    if (!s.at || Date.now() - s.at > 5_000) void refreshCell(sheet, cell);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

const EMPTY: CellState = { value: null, at: null, error: null, loading: false, signIn: null };

/** "just now", "3 min ago"… */
export function ago(at: number | null): string {
  if (!at) return "not read yet";
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The sheet link used last, to suggest it for the next cell. */
const LAST_LINK = "notebook.sheets.lastLink";
export function lastSheetLink(): string {
  try {
    return localStorage.getItem(LAST_LINK) ?? "";
  } catch {
    return "";
  }
}
export function rememberSheetLink(link: string) {
  try {
    localStorage.setItem(LAST_LINK, link);
  } catch {
    /* ignore */
  }
}
