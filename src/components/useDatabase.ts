// Everything a database view needs: its columns, rows, and ways to change them.
// A combined view (schema.sources) looks the same to the screens, but its rows come from other
// databases and every change is passed on to the row's own database.
import { useMemo } from "react";
import { createFromTemplate, useStore } from "../store.ts";
import type { DatabaseSchema, PageMeta, PropertyValue, SelectOption } from "../lib/types.ts";
import { nextColor } from "../lib/schemaOps.ts";
import { newId } from "../lib/templates.ts";
import { SOURCE, combine, isCombined, toSource } from "../lib/combine.ts";
import { myColors } from "./ColorPicker.tsx";
import { Computer } from "../lib/compute.ts";

const get = () => useStore.getState();
const schemaOf = (id: string): DatabaseSchema => get().pages[id]?.schema ?? { properties: [], views: [] };

/** Adds a choice to a select/status column of a real database. */
function addOptionTo(dbId: string, propId: string, name: string): SelectOption {
  const s = schemaOf(dbId);
  const prop = s.properties.find((p) => p.id === propId)!;
  const opts = prop.options ?? [];
  const existing = opts.find((o) => o.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (existing) return existing;
  const option: SelectOption = {
    id: newId(),
    name,
    color: nextColor(opts, myColors().map((c) => c.color)),
    ...(prop.type === "status" ? { group: "todo" as const } : {}),
  };
  get().update(dbId, {
    schema: { ...s, properties: s.properties.map((p) => (p.id === propId ? { ...p, options: [...opts, option] } : p)) },
  });
  return option;
}

/** Makes a row in a real database. New rows start with the default status, like Notion. */
export const createRowIn = (dbId: string, props: Record<string, PropertyValue>, title: string, templateId?: string | null) =>
  createRow(dbId, props, title, templateId);
/**
 * `templateId`: start from this template; null for a blank row; left out = the database's default
 * template (if it has one).
 */
function createRow(dbId: string, props: Record<string, PropertyValue>, title: string, templateId?: string | null) {
  const t = templateId === undefined ? schemaOf(dbId).defaultTemplate : templateId;
  const fromT = t ? get().pages[t]?.props ?? {} : {};
  const withDefaults = { ...props };
  for (const p of schemaOf(dbId).properties) {
    if (p.type === "status" && !(p.id in withDefaults) && !(p.id in fromT) && p.options?.length) {
      withDefaults[p.id] = (p.options.find((o) => o.group === "todo") ?? p.options[0]).id;
    }
  }
  return createFromTemplate(dbId, templateId, withDefaults, title);
}

export function useDatabase(dbId: string) {
  const pages = useStore((s) => s.pages);
  const db = pages[dbId];
  const combined = isCombined(db);
  const view = useMemo(() => {
    if (combined) return { ...combine(pages, db), errors: new Map<string, string>() };
    const calc = new Computer(pages);
    const rows = calc.rows(dbId);
    const schema = calc.schema(dbId);
    return { schema, rows, columns: null, sources: [] as PageMeta[], errors: calc.errors };
  }, [pages, db, dbId, combined]);

  const actions = useMemo(() => {
    if (!combined) {
      return {
        setSchema(next: DatabaseSchema) {
          get().update(dbId, { schema: next });
        },
        setValue(rowId: string, propId: string, value: PropertyValue) {
          const row = get().pages[rowId];
          if (!row) return;
          if (propId === "title") get().update(rowId, { title: String(value ?? "") });
          else if (schemaOf(dbId).properties.find((p) => p.id === propId)?.type !== "formula")
            get().update(rowId, { props: { ...row.props, [propId]: value } });
        },
        addOption: (propId: string, name: string) => addOptionTo(dbId, propId, name),
        addRow: (props: Record<string, PropertyValue> = {}, title = "", templateId?: string | null) =>
          createRow(dbId, props, title, templateId),
      };
    }

    // ----- combined view -----
    const current = () => combine(get().pages, get().pages[dbId]);
    const toSourceProps = (srcId: string, props: Record<string, PropertyValue>) => {
      const c = current();
      const out: Record<string, PropertyValue> = {};
      for (const [key, v] of Object.entries(props)) {
        const target = c.columns.get(key)?.get(srcId);
        const merged = c.schema.properties.find((p) => p.id === key);
        if (!target || !merged || target.type === "formula") continue;
        out[target.id] = toSource(merged, v, (name) => addOptionTo(srcId, target.id, name).id);
      }
      return out;
    };
    return {
      // Only the views (and which databases are combined) belong to a combined view;
      // its columns always come from the source databases.
      setSchema(next: DatabaseSchema) {
        get().update(dbId, {
          schema: { properties: [], views: next.views, sources: next.sources, defaultSource: next.defaultSource },
        });
      },
      setValue(rowId: string, propId: string, value: PropertyValue) {
        const row = get().pages[rowId];
        if (!row?.parentId || propId === SOURCE) return;
        if (propId === "title") return get().update(rowId, { title: String(value ?? "") });
        const mapped = toSourceProps(row.parentId, { [propId]: value });
        if (Object.keys(mapped).length) get().update(rowId, { props: { ...row.props, ...mapped } });
      },
      /** The real choice is made in the row's database when the value is set. */
      addOption(propId: string, name: string): SelectOption {
        return { id: `${propId}|${name.trim().toLowerCase()}`, name, color: "gray" };
      },
      addRow(props: Record<string, PropertyValue> = {}, title = "", _templateId?: string | null) {
        const c = current();
        const target =
          (typeof props[SOURCE] === "string" && c.sources.find((s) => s.id === props[SOURCE])) ||
          c.sources.find((s) => s.id === schemaOf(dbId).defaultSource) ||
          c.sources[0];
        if (!target) throw new Error("Choose which databases to combine first.");
        return createRow(target.id, toSourceProps(target.id, props), title);
      },
    };
  }, [dbId, combined]);

  return {
    db,
    schema: view.schema,
    rows: view.rows,
    /** Formula columns with a mistake: column id → what's wrong. */
    formulaErrors: view.errors,
    combined,
    sources: view.sources,
    /** Opens a row's page (simple-row databases have no pages to open). */
    open: (rowId: string) => {
      if (!view.schema.simpleRows) window.location.hash = `/p/${rowId}`;
    },
    simple: view.schema.simpleRows === true,
    /** The page this database is shown inside, if any (set by DatabaseView). */
    contextPageId: null as string | null,
    /** Locked databases keep their columns and views as they are (rows can still be edited). */
    locked: db?.locked === true,
    ...actions,
  };
}

export type DatabaseApi = ReturnType<typeof useDatabase>;
