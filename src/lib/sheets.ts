// Google Sheets in pages:
//   - a "Google Sheet" block shows the real spreadsheet, editable, right in the page (Google's own
//     editor in a frame, using your Google sign-in in this browser);
//   - a "sheet cell" shows one cell's value inside your text and keeps it up to date.
//
// Cell values come one of two ways (only the cells you show are fetched, straight from Google):
//   - With "Google Sheets" connected in Settings (website): through the Google Sheets API, read-only,
//     so private sheets work too.
//   - Otherwise: Google's public data link, for sheets shared as "Anyone with the link" (viewer is
//     enough). No sign-in. In the desktop app the request goes through the app itself.

export interface SheetRef {
  /** The spreadsheet's id (from its link). */
  id: string;
  /** Which tab (from "#gid=…" in the link); none = the first tab. */
  gid?: string;
}

export interface CellRef {
  /** A tab name, when the cell was written like "Budget!B2". */
  sheet?: string;
  /** The cell, like "B2". */
  cell: string;
}

const ID = /^[A-Za-z0-9_-]{25,}$/;

/** Reads a Google Sheets link (or a bare spreadsheet id). Null when it isn't one. */
export function parseSheetLink(input: string): SheetRef | null {
  const s = input.trim();
  if (ID.test(s)) return { id: s };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (url.hostname !== "docs.google.com") return null;
  const m = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{25,})(?:\/|$)/.exec(url.pathname);
  if (!m || m[1] === "e") return null; // "/d/e/…" links are published copies, not the sheet itself
  const gid = /(?:^|[#&?])gid=(\d+)/.exec(`${url.search}${url.hash}`)?.[1];
  return gid ? { id: m[1], gid } : { id: m[1] };
}

/** Reads "B2", "$B$2", "Budget!B2" or "'Q1 numbers'!B2". Null when it isn't a single cell. */
export function parseCellRef(input: string): CellRef | null {
  const s = input.trim();
  const m = /^(?:(?:'((?:[^']|'')+)'|([^!'\s][^!]*))!)?\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/.exec(s);
  if (!m) return null;
  const sheet = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2]?.trim();
  const cell = `${m[3].toUpperCase()}${m[4]}`;
  return sheet ? { sheet, cell } : { cell };
}

/** How a cell is written back for people: "B2" or "Budget!B2". */
export function cellLabel(c: CellRef): string {
  if (!c.sheet) return c.cell;
  return /^[A-Za-z0-9_]+$/.test(c.sheet) ? `${c.sheet}!${c.cell}` : `'${c.sheet.replace(/'/g, "''")}'!${c.cell}`;
}

/** The spreadsheet in Google's editor, ready to put in a frame. */
export function sheetEditUrl(ref: SheetRef, menus = false): string {
  const params = menus ? "" : "?rm=minimal";
  return `https://docs.google.com/spreadsheets/d/${ref.id}/edit${params}${ref.gid ? `#gid=${ref.gid}` : ""}`;
}

/** The spreadsheet's own page (to open in a new tab). */
export function sheetOpenUrl(ref: SheetRef): string {
  return `https://docs.google.com/spreadsheets/d/${ref.id}/edit${ref.gid ? `#gid=${ref.gid}` : ""}`;
}

/** Google's data link for one cell (comes back as a one-line CSV with the value as shown in the sheet). */
export function cellDataUrl(ref: SheetRef, c: CellRef): string {
  const q = new URLSearchParams({ tqx: "out:csv", headers: "0", range: c.cell });
  if (c.sheet) q.set("sheet", c.sheet);
  else if (ref.gid) q.set("gid", ref.gid);
  return `https://docs.google.com/spreadsheets/d/${ref.id}/gviz/tq?${q}`;
}

/** Why a cell couldn't be read: "not-shared" can be fixed by connecting Google Sheets. */
export class SheetError extends Error {
  code: "not-shared" | "signed-out" | "other";
  constructor(message: string, code: "not-shared" | "signed-out" | "other" = "other") {
    super(message);
    this.code = code;
  }
}

/** Turns Google's answer into the cell's value, or explains what went wrong. */
export function readCellAnswer(status: number, contentType: string, body: string): string {
  if (status === 404) throw new SheetError("That spreadsheet wasn't found. Check the link.");
  if (status === 401 || status === 403 || /text\/html/i.test(contentType) || /^\s*</.test(body))
    throw new SheetError(
      'This sheet isn\'t shared publicly. In Google Sheets, click Share and set General access to "Anyone with the link".',
      "not-shared",
    );
  if (status < 200 || status >= 300) throw new SheetError(`Google Sheets answered ${status}. Try again later.`);
  if (/^\s*\{/.test(body)) {
    // Errors come back as JSON, e.g. a cell or tab that doesn't exist.
    let reason = "";
    try {
      const j = JSON.parse(body) as { errors?: { reason?: string; detailed_message?: string }[] };
      reason = j.errors?.[0]?.reason ?? "";
    } catch {
      /* fall through */
    }
    if (reason === "invalid_range") throw new SheetError("That cell or tab isn't in the sheet.");
    throw new SheetError("Google Sheets couldn't read that cell.");
  }
  return firstCsvField(body);
}

/** The first value of a CSV ("" when the cell is empty). */
export function firstCsvField(csv: string): string {
  const s = csv.replace(/^﻿/, "");
  if (!s.trim()) return "";
  if (s[0] !== '"') return s.split(/[,\r\n]/)[0];
  let out = "";
  for (let i = 1; i < s.length; i++) {
    if (s[i] === '"') {
      if (s[i + 1] === '"') {
        out += '"';
        i++;
      } else break;
    } else out += s[i];
  }
  return out;
}

// ---------- the Google Sheets API (when connected) ----------

const API = "https://sheets.googleapis.com/v4/spreadsheets";

/** The API address for one cell. Without a tab name it reads the first tab, so pass the tab's title. */
export function cellApiUrl(ref: SheetRef, c: CellRef, tabTitle?: string): string {
  const tab = c.sheet ?? tabTitle;
  const range = tab ? `'${tab.replace(/'/g, "''")}'!${c.cell}` : c.cell;
  return `${API}/${ref.id}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`;
}

/** The API address listing a spreadsheet's tabs (to find the one a "#gid=…" link points at). */
export const tabsApiUrl = (ref: SheetRef) => `${API}/${ref.id}?fields=sheets.properties(sheetId%2Ctitle)`;

export function tabTitle(body: string, gid: string): string | undefined {
  try {
    const j = JSON.parse(body) as { sheets?: { properties?: { sheetId?: number; title?: string } }[] };
    return j.sheets?.find((s) => String(s.properties?.sheetId) === gid)?.properties?.title;
  } catch {
    return undefined;
  }
}

/** Turns the API's answer into the cell's value, or explains what went wrong. */
export function readApiAnswer(status: number, body: string): string {
  if (status === 401) throw new SheetError("Your Google Sheets sign-in ran out. Click Reconnect.", "signed-out");
  if (status === 403) {
    if (/SERVICE_DISABLED|has not been used|is disabled/i.test(body))
      throw new SheetError("The Google Sheets API is turned off in this app's Google Cloud project.");
    throw new SheetError("Your Google account can't open this sheet. Ask its owner to share it with you.");
  }
  if (status === 404) throw new SheetError("That spreadsheet wasn't found. Check the link.");
  if (status === 400) throw new SheetError("That cell or tab isn't in the sheet.");
  if (status < 200 || status >= 300) throw new SheetError(`Google Sheets answered ${status}. Try again later.`);
  try {
    const j = JSON.parse(body) as { values?: unknown[][] };
    const v = j.values?.[0]?.[0];
    return v === undefined || v === null ? "" : String(v);
  } catch {
    throw new SheetError("Google Sheets sent something unexpected. Try again later.");
  }
}
