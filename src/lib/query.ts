// Filtering, sorting and grouping database rows. Pure functions, no React.
import { filesOf } from "./files.ts";
import { isTemplateRow } from "./rowTemplates.ts";
import type {
  DatabaseSchema,
  Filter,
  PageMeta,
  Property,
  PropertyValue,
  SelectOption,
  Sort,
} from "./types.ts";
import { addDays, dayOf, today } from "./dates.ts";
import { effectiveType } from "./formula.ts";

export const TITLE = "title";

export function valueOf(row: PageMeta, propertyId: string): PropertyValue {
  if (propertyId === TITLE) return row.title;
  return row.props[propertyId] ?? null;
}

export function isEmptyValue(v: PropertyValue): boolean {
  return v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

function findProp(schema: DatabaseSchema, id: string): Property | undefined {
  return schema.properties.find((p) => p.id === id);
}

/** The words a value shows on screen, used for "contains" filters and text sorting. */
export function displayText(prop: Property | undefined, v: PropertyValue): string {
  if (v === null || v === undefined) return "";
  if (prop?.type === "files") return filesOf(v).map((f) => f.name).join(", ");
  if (prop?.type === "button") return "";
  if (prop?.options) {
    const ids = Array.isArray(v) ? v : [String(v)];
    return ids
      .map((id) => prop.options!.find((o) => o.id === id)?.name ?? "")
      .filter(Boolean)
      .join(", ");
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return Array.isArray(v) ? v.join(", ") : String(v);
}

/**
 * Things a filter can refer to besides fixed values:
 *   "@page"      the page this database is shown in (e.g. tasks of *this* project)
 *   "$var:<id>"  a shared value you can change once for every view that uses it
 */
export interface QueryContext {
  pageId?: string | null;
  vars?: Record<string, string>; // shared value id → its text
  pages?: Record<string, PageMeta>;
}

export const PAGE_REF = "@page";
export const VAR_PREFIX = "$var:";

/** A filter's value with "@page" and shared values filled in (choices matched by name). */
export function resolveValue(raw: string, prop: Property | undefined, ctx?: QueryContext): string {
  if (raw === PAGE_REF) return ctx?.pageId ?? "\u0000none";
  if (!raw.startsWith(VAR_PREFIX)) return raw;
  const text = (ctx?.vars?.[raw.slice(VAR_PREFIX.length)] ?? "").trim();
  if (!text) return "";
  if (prop?.options) return prop.options.find((o) => o.name.toLowerCase() === text.toLowerCase())?.id ?? "\u0000none";
  if (prop?.type === "relation" && ctx?.pages) {
    const hit = Object.values(ctx.pages).find(
      (p) => p.parentId === prop.relation?.databaseId && !p.trashedAt && !isTemplateRow(p) && p.title.trim().toLowerCase() === text.toLowerCase(),
    );
    return hit?.id ?? "\u0000none";
  }
  return text;
}

export function matchesFilter(row: PageMeta, f: Filter, schema: DatabaseSchema, ctx?: QueryContext): boolean {
  const prop = findProp(schema, f.propertyId);
  if (f.propertyId !== TITLE && !prop) return true; // property was deleted: ignore filter
  const v = valueOf(row, f.propertyId);
  const val = resolveValue(f.value ?? "", prop, ctx);
  switch (f.op) {
    case "is_empty":
      return isEmptyValue(v);
    case "is_not_empty":
      return !isEmptyValue(v);
    case "checked":
      return v === true;
    case "unchecked":
      return v !== true;
    case "contains":
      if (val === "") return true;
      if (Array.isArray(v)) return v.includes(val);
      return displayText(prop, v).toLowerCase().includes(val.toLowerCase());
    case "is":
      if (val === "") return true;
      if (Array.isArray(v)) return v.includes(val);
      if (prop && effectiveType(prop) === "date") return typeof v === "string" && dayOf(v) === resolveDay(val);
      return String(v ?? "").toLowerCase() === val.toLowerCase();
    case "is_not":
      if (val === "") return true;
      if (Array.isArray(v)) return !v.includes(val);
      return String(v ?? "").toLowerCase() !== val.toLowerCase();
    case "before":
      if (typeof v === "number") return v < Number(val);
      return typeof v === "string" && v !== "" && dayOf(v) < resolveDay(val);
    case "after":
      if (typeof v === "number") return v > Number(val);
      return typeof v === "string" && v !== "" && dayOf(v) > resolveDay(val);
  }
}

/** Date filters can say "today" so they stay useful over time. */
function resolveDay(val: string): string {
  return val === "today" ? today() : val;
}

function compare(a: PropertyValue, b: PropertyValue, prop: Property | undefined): number {
  // Empty values always go last, whichever way you sort.
  const ea = isEmptyValue(a);
  const eb = isEmptyValue(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (prop?.type === "relation") return (Array.isArray(a) ? a.length : 0) - (Array.isArray(b) ? b.length : 0);
  if (prop?.options && (prop.type === "select" || prop.type === "status")) {
    // Sort options in the order they are listed, like Notion.
    const idx = (v: PropertyValue) => prop.options!.findIndex((o) => o.id === v);
    return idx(a) - idx(b);
  }
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return displayText(prop, a).localeCompare(displayText(prop, b), undefined, { numeric: true });
}

export function queryRows(
  rows: PageMeta[],
  schema: DatabaseSchema,
  filters: Filter[],
  sorts: Sort[],
  ctx?: QueryContext,
): PageMeta[] {
  const kept = rows.filter((r) => filters.every((f) => matchesFilter(r, f, schema, ctx)));
  return kept.sort((a, b) => {
    for (const s of sorts) {
      const prop = findProp(schema, s.propertyId);
      // Empty-last holds in both directions, so only flip non-empty comparisons.
      const va = valueOf(a, s.propertyId);
      const vb = valueOf(b, s.propertyId);
      let c = compare(va, vb, prop);
      if (s.direction === "desc" && !isEmptyValue(va) && !isEmptyValue(vb)) c = -c;
      if (c !== 0) return c;
    }
    return a.position - b.position;
  });
}

export interface Group {
  option: SelectOption | null; // null = rows with no value
  rows: PageMeta[];
}

/** Splits rows into board columns by a select/status property. */
export function groupRows(rows: PageMeta[], prop: Property, linkedRows?: PageMeta[]): Group[] {
  // Grouping by a relation: one column per row in the linked database; a card linked to two of
  // them shows in both.
  const options: SelectOption[] =
    prop.type === "relation"
      ? (linkedRows ?? []).map((r) => ({ id: r.id, name: r.title || "Untitled", color: "gray" }))
      : (prop.options ?? []);
  const groups: Group[] = options.map((option) => ({ option, rows: [] }));
  const none: Group = { option: null, rows: [] };
  for (const r of rows) {
    const v = r.props[prop.id];
    if (prop.type === "relation") {
      const ids = Array.isArray(v) ? v : [];
      const hit = groups.filter((g) => ids.includes(g.option!.id));
      if (hit.length) hit.forEach((g) => g.rows.push(r));
      else none.rows.push(r);
      continue;
    }
    const g = groups.find((g) => g.option!.id === v);
    (g ?? none).rows.push(r);
  }
  return none.rows.length > 0 || groups.length === 0 ? [none, ...groups] : groups;
}

/**
 * Whether a row counts as finished: its status is in the "done" group,
 * or it has a checkbox that is ticked.
 */
export function isDone(row: PageMeta, schema: DatabaseSchema): boolean {
  for (const p of schema.properties) {
    const v = row.props[p.id];
    if (p.type === "status" && v) {
      if (p.options?.find((o) => o.id === v)?.group === "done") return true;
    }
    if (p.type === "checkbox" && v === true) return true;
  }
  return false;
}

export function hasDoneMarker(schema: DatabaseSchema): boolean {
  return schema.properties.some((p) => p.type === "status" || p.type === "checkbox");
}

export interface DueItem {
  row: PageMeta;
  database: PageMeta;
  date: string;
}

/** Unfinished rows with a date, across every database, that are overdue or due within `days`. */
export function upcoming(pages: PageMeta[], days = 7, now = today()): DueItem[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const horizon = addDays(now, days);
  const items: DueItem[] = [];
  for (const row of pages) {
    if (row.trashedAt || !row.parentId || isTemplateRow(row)) continue;
    const db = byId.get(row.parentId);
    if (!db || db.kind !== "database" || !db.schema || db.trashedAt) continue;
    if (!hasDoneMarker(db.schema) || isDone(row, db.schema)) continue;
    const dateProp = db.schema.properties.find((p) => p.type === "date");
    const v = dateProp && row.props[dateProp.id];
    if (typeof v !== "string" || !v) continue;
    if (dayOf(v) <= horizon) items.push({ row, database: db, date: v });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/** The color from a view's color rules that this row matches first (e.g. overdue → red), if any. */
export function ruleColor(row: PageMeta, rules: { color: string; filters: Filter[] }[] | undefined, schema: DatabaseSchema): string | null {
  for (const r of rules ?? []) if (r.filters.length && r.filters.every((f) => matchesFilter(row, f, schema))) return r.color;
  return null;
}
