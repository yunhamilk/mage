// Everything a database view needs: its columns, rows, and ways to change them.
import { useMemo } from "react";
import { rowsOf, useStore } from "../store.ts";
import type { DatabaseSchema, PropertyValue, SelectOption } from "../lib/types.ts";
import { nextColor } from "../lib/schemaOps.ts";
import { newId } from "../lib/templates.ts";

export function useDatabase(dbId: string) {
  const pages = useStore((s) => s.pages);
  const db = pages[dbId];
  const schema: DatabaseSchema = db?.schema ?? { properties: [], views: [] };
  const rows = useMemo(() => rowsOf(pages, dbId), [pages, dbId]);

  const actions = useMemo(() => {
    const get = () => useStore.getState();
    const currentSchema = () => get().pages[dbId]?.schema ?? { properties: [], views: [] };
    return {
      setSchema(next: DatabaseSchema) {
        get().update(dbId, { schema: next });
      },
      setValue(rowId: string, propId: string, value: PropertyValue) {
        const row = get().pages[rowId];
        if (!row) return;
        if (propId === "title") get().update(rowId, { title: String(value ?? "") });
        else get().update(rowId, { props: { ...row.props, [propId]: value } });
      },
      /** Creates a new choice for a select/status column and returns it. */
      addOption(propId: string, name: string): SelectOption {
        const s = currentSchema();
        const prop = s.properties.find((p) => p.id === propId)!;
        const opts = prop.options ?? [];
        const option: SelectOption = {
          id: newId(),
          name,
          color: nextColor(opts),
          ...(prop.type === "status" ? { group: "todo" as const } : {}),
        };
        get().update(dbId, {
          schema: {
            ...s,
            properties: s.properties.map((p) =>
              p.id === propId ? { ...p, options: [...opts, option] } : p,
            ),
          },
        });
        return option;
      },
      addRow(props: Record<string, PropertyValue> = {}, title = "") {
        // New rows start with the default status, like Notion.
        const s = currentSchema();
        const withDefaults = { ...props };
        for (const p of s.properties) {
          if (p.type === "status" && !(p.id in withDefaults) && p.options?.length) {
            withDefaults[p.id] = (p.options.find((o) => o.group === "todo") ?? p.options[0]).id;
          }
        }
        return get().create({ parentId: dbId, title, props: withDefaults });
      },
    };
  }, [dbId]);

  return { db, schema, rows, ...actions };
}

export type DatabaseApi = ReturnType<typeof useDatabase>;
