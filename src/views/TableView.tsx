import { useState } from "react";
import { ArrowUpRight, Plus, Trash2 } from "lucide-react";
import type { PageMeta, Property, View } from "../lib/types.ts";
import { isDone } from "../lib/query.ts";
import { repeatKey } from "../lib/recurrence.ts";
import { remindKey } from "../lib/automations.ts";
import { newProperty, updateView } from "../lib/schemaOps.ts";
import { pageHref } from "../lib/router.ts";
import { useStore } from "../store.ts";
import { PropValue } from "../components/PropValue.tsx";
import { PropertyMenu } from "../components/PropertyMenu.tsx";
import { PropIcon } from "../components/PropIcon.tsx";
import type { DatabaseApi } from "../components/useDatabase.ts";

export function TableView({ view, rows, dbApi }: { view: View; rows: PageMeta[]; dbApi: DatabaseApi }) {
  const { schema, setSchema, setValue, addOption, addRow, combined, locked } = dbApi;
  // Combined views take their columns from other databases; locked databases keep theirs as they are.
  const fixedColumns = combined || locked;
  const [menu, setMenu] = useState<{ prop: Property; anchor: HTMLElement } | null>(null);
  const visible = schema.properties.filter((p) => !view.hiddenProperties.includes(p.id));
  const titleHidden = view.hiddenProperties.includes("title");
  const [focusRow, setFocusRow] = useState<string | null>(null);

  const addProperty = (anchor: HTMLElement) => {
    const prop = newProperty(schema);
    setSchema({ ...schema, properties: [...schema.properties, prop] });
    setMenu({ prop, anchor });
  };

  return (
    <div className="table-wrap">
      <table className="db-table">
        <thead>
          <tr>
            {titleHidden ? (
              <th className="col-open" />
            ) : (
              <th className="col-title">
                <span className="th-inner">
                  <PropIcon type="title" /> Name
                </span>
              </th>
            )}
            {visible.map((p) => (
              <th key={p.id}>
                {fixedColumns ? (
                  <span className="th-inner" title={combined ? "Edit this column in its own database" : "Unlock to edit columns"}>
                    <PropIcon type={p.type} /> <span className="th-name">{p.name}</span>
                  </span>
                ) : (
                  <button className="th-inner th-btn" onClick={(e) => setMenu({ prop: p, anchor: e.currentTarget })}>
                    <PropIcon type={p.type} /> <span className="th-name">{p.name}</span>
                  </button>
                )}
              </th>
            ))}
            <th className="col-add">
              {!fixedColumns && (
                <button
                  className="th-inner th-btn"
                  onClick={(e) => addProperty(e.currentTarget)}
                  aria-label="Add a property"
                  title="Add a property"
                >
                  <Plus size={14} />
                </button>
              )}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {titleHidden ? (
                <td className="col-open">
                  <a className="open-only" href={pageHref(r.id)} title={r.title || "Open"}>
                    <ArrowUpRight size={14} />
                  </a>
                </td>
              ) : (
              <td className="col-title">
                <div className="title-cell">
                  {r.icon && <span className="row-icon">{r.icon}</span>}
                  <input
                    className="bare-input title-input"
                    value={r.title}
                    autoFocus={focusRow === r.id}
                    placeholder="Untitled"
                    onChange={(e) => setValue(r.id, "title", e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const row = addRow();
                        setFocusRow(row.id);
                      }
                    }}
                  />
                  <span className="row-actions">
                    <a className="row-action" href={pageHref(r.id)} title="Open as page">
                      <ArrowUpRight size={13} /> Open
                    </a>
                    <button
                      className="row-action icon"
                      title="Delete"
                      onClick={() => useStore.getState().trash(r.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </span>
                </div>
              </td>
              )}
              {visible.map((p) => (
                <td key={p.id} className={`cell-${p.type}`}>
                  <PropValue
                    prop={p}
                    value={r.props[p.id] ?? null}
                    onChange={(v) => setValue(r.id, p.id, v)}
                    onAddOption={(name) => addOption(p.id, name)}
                    variant="cell"
                    warnOverdue={!isDone(r, schema)}
                    {...(p.type === "date" && !combined
                      ? {
                          repeat: r.props[repeatKey(p.id)],
                          onRepeat: (v: string | null) => setValue(r.id, repeatKey(p.id), v),
                          remind: r.props[remindKey(p.id)],
                          onRemind: (m: number | null) => setValue(r.id, remindKey(p.id), m),
                        }
                      : {})}
                  />
                </td>
              ))}
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      <button
        className="add-row"
        onClick={() => {
          const row = addRow(prefillFromFilters(view));
          setFocusRow(row.id);
        }}
      >
        <Plus size={14} /> New
      </button>
      {menu && (
        <PropertyMenu
          anchor={menu.anchor}
          prop={schema.properties.find((p) => p.id === menu.prop.id) ?? menu.prop}
          dbApi={dbApi}
          onClose={() => setMenu(null)}
          onHide={() =>
            setSchema(
              updateView(schema, view.id, {
                hiddenProperties: [...view.hiddenProperties, menu.prop.id],
              }),
            )
          }
        />
      )}
    </div>
  );
}

/** A new row made inside a filtered view should still show up in that view. */
export function prefillFromFilters(view: View) {
  const props: Record<string, string | boolean | string[]> = {};
  for (const f of view.filters) {
    if (f.propertyId === "title") continue;
    if (f.op === "is" && f.value) props[f.propertyId] = f.value;
    if (f.op === "checked") props[f.propertyId] = true;
  }
  return props;
}
