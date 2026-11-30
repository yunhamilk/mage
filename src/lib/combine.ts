// Combined views: one database view that shows the rows of several databases together.
// Columns with the same name and type are merged (e.g. "Due" dates from Tasks and Homework),
// choices are merged by name, and a "Source" column says where each row lives.
// Editing a cell writes the change back to the row's own database.
import type { DatabaseSchema, PageMeta, Property, PropertyValue, SelectOption } from "./types.ts";
import { COLORS, hasOptions } from "./schemaOps.ts";
import { applyFormulas, effectiveType } from "./formula.ts";

export const SOURCE = "m:source";

export interface Combined {
  schema: DatabaseSchema;
  rows: PageMeta[];
  /** merged column id → (source database id → that database's column) */
  columns: Map<string, Map<string, Property>>;
  sources: PageMeta[];
}

// Columns match by name and kind of value (a formula that gives a date matches a date column).
const keyOf = (p: Property) => `m:${effectiveType(p)}:${p.name.trim().toLowerCase()}`;
const optionKey = (col: string, name: string) => `${col}|${name.trim().toLowerCase()}`;

export function isCombined(db: PageMeta | undefined): boolean {
  return Array.isArray(db?.schema?.sources);
}

export function combine(pages: Record<string, PageMeta>, db: PageMeta): Combined {
  const own = db.schema!;
  const sources = (own.sources ?? [])
    .map((id) => pages[id])
    .filter((p): p is PageMeta => Boolean(p && p.kind === "database" && !p.trashedAt && p.schema && !isCombined(p)));

  const merged = new Map<string, Property>();
  const columns = new Map<string, Map<string, Property>>();
  // Work out each source's formulas first, so merged columns hold real values.
  const computed = new Map(
    sources.map((src) => {
      const own = Object.values(pages).filter((r) => r.parentId === src.id && !r.trashedAt);
      return [src.id, applyFormulas(own, src.schema!)] as const;
    }),
  );
  for (const src of sources) {
    for (const p of computed.get(src.id)!.schema.properties) {
      const key = keyOf(p);
      const type = effectiveType(p);
      if (!merged.has(key)) {
        merged.set(key, { id: key, name: p.name, type, ...(hasOptions(type) ? { options: [] } : {}) });
        columns.set(key, new Map());
      }
      columns.get(key)!.set(src.id, p);
      const m = merged.get(key)!;
      for (const o of p.options ?? []) {
        const id = optionKey(key, o.name);
        if (!m.options!.some((x) => x.id === id)) m.options!.push({ ...o, id });
      }
    }
  }

  const source: Property = {
    id: SOURCE,
    name: "Source",
    type: "select",
    options: sources.map((s, i) => ({ id: s.id, name: s.title || "Untitled", color: COLORS[(i + 5) % COLORS.length] })),
  };

  const rows: PageMeta[] = [];
  for (const src of sources) {
    for (const row of computed.get(src.id)!.rows) {
      const props: Record<string, PropertyValue> = { [SOURCE]: src.id };
      for (const [key, bySource] of columns) {
        const p = bySource.get(src.id);
        if (!p) continue;
        const v = row.props[p.id] ?? null;
        props[key] = hasOptions(p.type) ? toMerged(key, p, v) : v;
      }
      rows.push({ ...row, props });
    }
  }

  return {
    schema: { ...own, properties: [source, ...merged.values()] },
    rows,
    columns,
    sources,
  };
}

function toMerged(key: string, p: Property, v: PropertyValue): PropertyValue {
  const name = (id: unknown) => p.options?.find((o) => o.id === id)?.name;
  if (Array.isArray(v)) return v.map(name).filter((n): n is string => Boolean(n)).map((n) => optionKey(key, n));
  const n = name(v);
  return n ? optionKey(key, n) : null;
}

/**
 * Turns a value from the combined view back into the source database's own value.
 * `ensureOption` finds (or creates) the source database's choice with a given name.
 */
export function toSource(merged: Property, v: PropertyValue, ensureOption: (name: string) => string): PropertyValue {
  if (!hasOptions(merged.type)) return v;
  const nameOf = (id: unknown) => merged.options?.find((o: SelectOption) => o.id === id)?.name ?? String(id).split("|")[1];
  if (Array.isArray(v)) return v.map((id) => ensureOption(nameOf(id)));
  return v === null || v === "" ? null : ensureOption(nameOf(v));
}
