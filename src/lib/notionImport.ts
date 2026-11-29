// Turns a Notion export ("Markdown & CSV" zip, or a single database CSV) into our pages.
// Pure functions, no React or network. The import dialog does the uploading and saving.
//
// A Notion export looks like:
//   Page 1a2b…(32 hex).md            a page
//   Page 1a2b….md + Page 1a2b…/      …and the folder holding the pages inside it
//   Calendar 3c4d….csv               a database (only rows that match the current view)
//   Calendar 3c4d…_all.csv           the same database, every row (preferred)
//   Calendar 3c4d…/Event 5e6f….md    the body of each row

import type {
  DatabaseSchema,
  NewPage,
  OptionColor,
  Property,
  PropertyType,
  PropertyValue,
  SelectOption,
  StatusGroup,
  View,
} from "./types.ts";
import { COLORS } from "./schemaOps.ts";
import { makeView, newId } from "./templates.ts";

// ---------- CSV ----------

/** Reads CSV text (quotes, commas and line breaks inside quotes are handled). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

// ---------- Names & paths ----------

const ID_RE = /\s[0-9a-f]{32}$/i;

/** "Tasks 1a2b…(32 hex).csv" → "Tasks" */
export function stripNotionId(fileName: string): string {
  return fileName
    .replace(/\.(md|csv)$/i, "")
    .replace(/_all$/, "")
    .replace(ID_RE, "")
    .trim();
}

const norm = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");

const dirname = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Resolves a link written inside `fromFile` (relative, URL-encoded) to a path in the zip. */
export function resolvePath(fromFile: string, link: string): string {
  let decoded = link;
  try {
    decoded = decodeURIComponent(link);
  } catch {
    /* keep as is */
  }
  const parts = (dirname(fromFile) ? dirname(fromFile).split("/") : []).concat(decoded.split("/"));
  const out: string[] = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return out.join("/");
}

// ---------- Dates ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

function parseTime(t: string | undefined): string | null {
  if (!t) return null;
  const m = t.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 23) return null;
  return `${pad(h)}:${m[2]}`;
}

/** One date (maybe with a time) in any of the formats Notion uses. */
function parseOne(raw: string): string | null {
  // Drop a trailing time zone like "(PST)", "(GMT+9)", "Z" or "+09:00".
  const s = raw
    .trim()
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/(Z|[+-]\d{2}:?\d{2})$/, "")
    .trim();
  let y: number, mo: number, d: number, rest: string | undefined;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](.+))?$/))) {
    [y, mo, d, rest] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4]];
  } else if ((m = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(.+))?$/))) {
    // "November 29, 2026 2:30 PM"
    const idx = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (idx < 0) return null;
    [y, mo, d, rest] = [Number(m[3]), idx + 1, Number(m[2]), m[4]];
  } else if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{4})(?:,?\s+(.+))?$/))) {
    // "29 November 2026"
    const idx = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (idx < 0) return null;
    [y, mo, d, rest] = [Number(m[3]), idx + 1, Number(m[1]), m[4]];
  } else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(.+))?$/))) {
    // "11/29/2026" (US) or "29/11/2026" when the first number can't be a month
    const a = Number(m[1]);
    const b = Number(m[2]);
    [mo, d] = a > 12 ? [b, a] : [a, b];
    [y, rest] = [Number(m[3]), m[4]];
  } else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const day = `${y}-${pad(mo)}-${pad(d)}`;
  if (rest === undefined) return day;
  const time = parseTime(rest);
  if (time === null) return null;
  return time === "00:00" && /^00:00(:00)?(\.0+)?$/.test(rest.trim()) ? day : `${day}T${time}`;
}

/** Notion date text → { start, end? } in our "YYYY-MM-DD[THH:mm]" format, or null. */
export function parseNotionDate(raw: string): { start: string; end?: string } | null {
  const text = raw.trim();
  if (!text) return null;
  const [a, b] = text.split(/\s*(?:→|->)\s*/);
  const start = parseOne(a);
  if (!start) return null;
  if (b === undefined) return { start };
  // "November 29, 2026 2:00 PM → 4:00 PM": the end may be only a time.
  const end = parseOne(b) ?? (parseTime(b) ? `${start.slice(0, 10)}T${parseTime(b)}` : null);
  return end ? { start, end } : { start };
}

// ---------- Columns ----------

export interface ColumnPlan {
  index: number; // position in the CSV row
  name: string;
  type: PropertyType;
  include: boolean;
}

/** Notion writes links to other pages as "Title (https://www.notion.so/…)". Keep just the title. */
export function cleanCell(v: string): string {
  return v.replace(/\s*\(https:\/\/www\.notion\.so\/[^)]*\)/g, "").trim();
}

const STATUS_NAME = /^(status|state|stage|progress)$/i;
const TAGS_NAME = /(tags?|labels?|categor(y|ies)|topics?)$/i;

export function inferType(name: string, values: string[]): PropertyType {
  const vals = values.map(cleanCell).filter((v) => v !== "");
  if (!vals.length) return /date|due|deadline|when/i.test(name) ? "date" : "text";
  if (vals.every((v) => parseNotionDate(v))) return "date";
  if (vals.every((v) => /^(yes|no)$/i.test(v))) return "checkbox";
  if (vals.every((v) => /^-?[\d,]*\.?\d+%?$/.test(v.replace(/^\$/, "")))) return "number";
  if (vals.every((v) => /^https?:\/\/\S+$/.test(v))) return "url";
  const distinct = new Set(vals);
  const short = vals.every((v) => v.length <= 40);
  if (STATUS_NAME.test(name) && distinct.size <= 12 && short) return "status";
  const tokens = vals.flatMap((v) => v.split(", "));
  const distinctTokens = new Set(tokens);
  const commaSeparated = vals.some((v) => v.includes(", "));
  if (
    tokens.every((t) => t.length <= 40) &&
    (TAGS_NAME.test(name) || (commaSeparated && distinctTokens.size < tokens.length))
  )
    return "multi_select";
  const limit = Math.max(2, Math.min(15, Math.floor(vals.length / 2)));
  if (short && distinct.size <= limit && distinct.size < vals.length) return "select";
  return "text";
}

export function inferColumns(header: string[], rows: string[][]): ColumnPlan[] {
  return header.slice(1).map((name, i) => ({
    index: i + 1,
    name: name.trim() || `Column ${i + 2}`,
    type: inferType(name, rows.map((r) => r[i + 1] ?? "")),
    include: true,
  }));
}

function statusGroup(name: string): StatusGroup {
  const n = name.toLowerCase();
  if (/not started|to ?do|backlog|planned|idea/.test(n)) return "todo";
  if (/done|complete|finished|closed|archived|cancel/.test(n)) return "done";
  if (/progress|doing|started|active|review|working|waiting/.test(n)) return "in_progress";
  return "todo";
}

const STATUS_COLOR: Record<StatusGroup, OptionColor> = {
  todo: "gray",
  in_progress: "blue",
  done: "green",
};

// ---------- One database ----------

export interface DbPlan {
  title: string;
  header: string[];
  rows: string[][];
  columns: ColumnPlan[];
}

export function planDatabase(title: string, csvText: string): DbPlan {
  const [header = ["Name"], ...rows] = parseCsv(csvText);
  return { title, header, rows, columns: inferColumns(header, rows) };
}

/** Builds the database schema and each row's values. Row ids/titles come back in CSV order. */
export function buildDatabase(plan: DbPlan): {
  schema: DatabaseSchema;
  rows: { title: string; props: Record<string, PropertyValue> }[];
} {
  const properties: Property[] = [];
  const fillers: ((row: string[], props: Record<string, PropertyValue>) => void)[] = [];

  for (const col of plan.columns) {
    if (!col.include) continue;
    const raw = (r: string[]) => cleanCell(r[col.index] ?? "");
    const prop: Property = { id: newId(), name: col.name, type: col.type };
    properties.push(prop);

    if (col.type === "select" || col.type === "status" || col.type === "multi_select") {
      const options: SelectOption[] = [];
      const optionId = (name: string) => {
        let o = options.find((x) => x.name === name);
        if (!o) {
          const group = col.type === "status" ? statusGroup(name) : undefined;
          o = {
            id: newId(),
            name,
            color: group ? STATUS_COLOR[group] : COLORS[(options.length + 1) % COLORS.length],
            ...(group ? { group } : {}),
          };
          options.push(o);
        }
        return o.id;
      };
      prop.options = options;
      fillers.push((r, props) => {
        const v = raw(r);
        if (col.type === "multi_select") props[prop.id] = v ? v.split(", ").map((t) => optionId(t.trim())) : [];
        else props[prop.id] = v ? optionId(v) : null;
      });
    } else if (col.type === "date") {
      // Notion date ranges keep their end in a second "… end" date column.
      const hasRanges = plan.rows.some((r) => parseNotionDate(raw(r))?.end);
      const endProp: Property | null = hasRanges ? { id: newId(), name: `${col.name} end`, type: "date" } : null;
      if (endProp) properties.push(endProp);
      fillers.push((r, props) => {
        const d = parseNotionDate(raw(r));
        props[prop.id] = d?.start ?? null;
        if (endProp) props[endProp.id] = d?.end ?? null;
      });
    } else if (col.type === "checkbox") {
      fillers.push((r, props) => (props[prop.id] = /^(yes|true|checked|x|✓|✅)$/i.test(raw(r))));
    } else if (col.type === "number") {
      fillers.push((r, props) => {
        const n = Number(raw(r).replace(/[$,%\s]/g, ""));
        props[prop.id] = raw(r) !== "" && !isNaN(n) ? n : null;
      });
    } else {
      fillers.push((r, props) => (props[prop.id] = raw(r) || null));
    }
  }

  const rows = plan.rows.map((r) => {
    const props: Record<string, PropertyValue> = {};
    for (const fill of fillers) fill(r, props);
    return { title: cleanCell(r[0] ?? ""), props };
  });

  // Views: a calendar first when there's a date (it's probably why you're importing it).
  const views: View[] = [];
  const dates = properties.filter((p) => p.type === "date");
  const mainDate =
    dates.find((p) => !/created|edited|updated|end$/i.test(p.name)) ?? dates[0];
  if (mainDate) views.push(makeView("calendar", "Calendar", { dateProperty: mainDate.id, showGoogleEvents: true }));
  views.push(makeView("table", "Table"));
  const group = properties.find((p) => p.type === "status") ?? properties.find((p) => p.type === "select");
  if (group) views.push(makeView("board", "Board", { groupBy: group.id }));

  return { schema: { properties, views }, rows };
}

// ---------- Whole export ----------

export interface ExportSummary {
  databases: (DbPlan & { path: string; folder: string })[];
  pages: { path: string; folder: string; title: string }[];
  /** Markdown files that hold the body of a database row. */
  rowBodies: number;
  images: string[]; // zip paths of images/PDFs referenced by pages
}

const decoder = new TextDecoder();
const text = (b: Uint8Array) => decoder.decode(b);

/** Looks through the export and works out what's in it. */
export function readExport(files: Map<string, Uint8Array>): ExportSummary {
  const paths = [...files.keys()].filter((p) => !p.startsWith("__MACOSX/") && !basename(p).startsWith("."));
  const csvs = paths.filter((p) => p.toLowerCase().endsWith(".csv"));
  // Prefer "X_all.csv" (every row) over "X.csv" (only rows the saved view showed).
  const chosen = csvs.filter((p) => p.endsWith("_all.csv") || !csvs.includes(p.replace(/\.csv$/, "_all.csv")));
  const databases = chosen.map((path) => ({
    path,
    folder: path.replace(/(_all)?\.csv$/i, ""),
    ...planDatabase(stripNotionId(basename(path)), text(files.get(path)!)),
  }));
  const dbFolders = new Set(databases.map((d) => d.folder));

  const mds = paths.filter((p) => p.toLowerCase().endsWith(".md"));
  const pages: ExportSummary["pages"] = [];
  let rowBodies = 0;
  for (const path of mds) {
    const folder = path.replace(/\.md$/i, "");
    if (dbFolders.has(dirname(path))) rowBodies++;
    // A full-page database exports as a .md next to its .csv; the database stands for both.
    else if (!dbFolders.has(folder)) pages.push({ path, folder, title: stripNotionId(basename(path)) });
  }

  const images = new Set<string>();
  for (const path of mds) {
    for (const m of text(files.get(path)!).matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
      if (/^https?:/i.test(m[1])) continue;
      const target = resolvePath(path, m[1]);
      if (files.has(target)) images.add(target);
    }
  }
  return { databases, pages, rowBodies, images: [...images] };
}

/** Removes the "# Title" line and the "Property: value" lines Notion puts at the top of a row's page. */
export function pageBody(md: string, propertyNames: string[] = []): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (lines[i]?.startsWith("# ")) i++;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (propertyNames.length) {
    const names = new Set(propertyNames.map((n) => n.toLowerCase()));
    let j = i;
    while (j < lines.length) {
      const m = lines[j].match(/^([^:]{1,80}):\s?/);
      if (!m || !names.has(m[1].trim().toLowerCase())) break;
      j++;
    }
    if (j > i) {
      i = j;
      while (i < lines.length && lines[i].trim() === "") i++;
    }
  }
  return lines.slice(i).join("\n").trim();
}

export interface ImportOptions {
  /** Converts Markdown to editor blocks (the dialog uses BlockNote for this). */
  toBlocks: (markdown: string) => unknown[];
  /** zip path → uploaded URL, for images. */
  uploads: Map<string, string>;
  /** Column choices the user made in the preview, keyed by database path. */
  columns?: Map<string, ColumnPlan[]>;
  /** Puts several top-level items under one "Imported from Notion" page. */
  wrapperTitle?: string;
}

/** Turns the export into pages ready to save, with parents, bodies and links worked out. */
export function buildImport(
  files: Map<string, Uint8Array>,
  summary: ExportSummary,
  opts: ImportOptions,
): NewPage[] {
  const out: NewPage[] = [];
  const byFolder = new Map<string, string>(); // folder path → page id
  const byFile = new Map<string, string>(); // .md/.csv path → page id
  const bodies: { id: string; path: string; props: string[] }[] = [];
  const parentFolder = new Map<string, string>(); // page id → folder its file sits in

  for (const p of summary.pages) {
    const id = newId();
    byFolder.set(p.folder, id);
    byFile.set(p.path, id);
    parentFolder.set(id, dirname(p.path));
    out.push({ id, kind: "page", title: p.title });
    bodies.push({ id, path: p.path, props: [] });
  }

  for (const db of summary.databases) {
    const plan = { ...db, columns: opts.columns?.get(db.path) ?? db.columns };
    const { schema, rows } = buildDatabase(plan);
    const dbId = newId();
    byFolder.set(db.folder, dbId);
    for (const ext of [".csv", "_all.csv", ".md"]) byFile.set(db.folder + ext, dbId);
    parentFolder.set(dbId, dirname(db.path));
    out.push({ id: dbId, kind: "database", title: db.title, schema });

    // Match each row with its .md file in the database's folder, by title.
    const mdFiles = [...files.keys()].filter((f) => dirname(f) === db.folder && f.toLowerCase().endsWith(".md"));
    const unused = new Set(mdFiles);
    const keyOf = (f: string) => norm(stripNotionId(basename(f)));
    const propNames = plan.columns.filter((c) => c.include).map((c) => c.name);
    rows.forEach((r, i) => {
      const id = newId();
      const want = norm(r.title || "Untitled");
      let match = [...unused].find((f) => keyOf(f) === want);
      // Notion shortens long file names.
      match ??= [...unused].find((f) => keyOf(f).length >= 8 && want.startsWith(keyOf(f)));
      out.push({ id, parentId: dbId, title: r.title, props: r.props, position: i + 1 });
      if (match) {
        unused.delete(match);
        byFile.set(match, id);
        byFolder.set(match.replace(/\.md$/i, ""), id);
        bodies.push({ id, path: match, props: [plan.header[0], ...propNames] });
      }
    });
    // Pages in the folder that no row claimed still come along, as rows without values.
    [...unused].forEach((f, i) => {
      const id = newId();
      out.push({ id, parentId: dbId, title: stripNotionId(basename(f)), position: rows.length + i + 1 });
      byFile.set(f, id);
      byFolder.set(f.replace(/\.md$/i, ""), id);
      bodies.push({ id, path: f, props: [plan.header[0], ...propNames] });
    });
  }

  // Parents: a file inside "X/" belongs to whatever "X.md" or "X.csv" became.
  const tops: NewPage[] = [];
  for (const page of out) {
    if (page.parentId) continue;
    const folder = parentFolder.get(page.id!) ?? "";
    const parent = byFolder.get(folder);
    if (parent && parent !== page.id) page.parentId = parent;
    else tops.push(page);
  }
  tops.forEach((p, i) => (p.position = i + 1));
  if (tops.length > 1 && opts.wrapperTitle) {
    const wrapper: NewPage = { id: newId(), kind: "page", title: opts.wrapperTitle, icon: "📥" };
    for (const p of tops) p.parentId = wrapper.id;
    out.unshift(wrapper);
  }

  // Bodies: fix image and page links, then convert Markdown to editor blocks.
  const byId = new Map(out.map((p) => [p.id, p]));
  for (const b of bodies) {
    let md = pageBody(text(files.get(b.path)!), b.props);
    md = md.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, (all, bang: string, label: string, link: string) => {
      if (/^[a-z]+:/i.test(link) || link.startsWith("#")) return all;
      const target = resolvePath(b.path, link);
      if (bang) {
        const url = opts.uploads.get(target);
        return url ? `![${label}](${url})` : label ? `*${label}*` : "";
      }
      const id = byFile.get(target);
      return id ? `[${label}](#/p/${id})` : label;
    });
    if (md) byId.get(b.id)!.content = opts.toBlocks(md);
  }
  return out;
}
