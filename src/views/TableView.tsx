import { useState } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Copy, Plus, Trash2 } from "lucide-react";
import { duplicate } from "../components/duplicate.ts";
import type { PageMeta, Property, PropertyValue, RollupFn, View } from "../lib/types.ts";
import { summariesFor, summarize } from "../lib/compute.ts";
import { effectiveType } from "../lib/formula.ts";
import { formatDate } from "../lib/dates.ts";
import { formatDuration } from "../components/RelationValue.tsx";
import { Popover, usePopover } from "../components/Popover.tsx";
import { isDone, ruleColor } from "../lib/query.ts";
import { tint } from "../lib/palette.ts";
import { repeatKey } from "../lib/recurrence.ts";
import { remindKey } from "../lib/automations.ts";
import { buttonProps, timerProps } from "../components/RelationValue.tsx";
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
  const [folded, setFolded] = useState<Set<string>>(new Set());
  // Sub-items: rows whose "Parent item" is another row here show indented under it.
  const parentProp = view.subItems ? schema.properties.find((p) => p.id === view.subItems && p.type === "relation") : undefined;
  const display: { row: PageMeta; depth: number; kids: number }[] = (() => {
    if (!parentProp) return rows.map((row) => ({ row, depth: 0, kids: 0 }));
    const here = new Set(rows.map((r) => r.id));
    const parentOf = (r: PageMeta) => {
      const ids = r.props[parentProp.id];
      return Array.isArray(ids) ? ids.find((id) => here.has(id) && id !== r.id) : undefined;
    };
    const children = new Map<string, PageMeta[]>();
    for (const r of rows) {
      const p = parentOf(r);
      if (p) children.set(p, [...(children.get(p) ?? []), r]);
    }
    const out: { row: PageMeta; depth: number; kids: number }[] = [];
    const seen = new Set<string>();
    const walk = (r: PageMeta, depth: number) => {
      if (seen.has(r.id)) return; // loops (A is B's parent and B is A's) show once
      seen.add(r.id);
      const kids = children.get(r.id) ?? [];
      out.push({ row: r, depth, kids: kids.length });
      if (!folded.has(r.id)) kids.forEach((k) => walk(k, depth + 1));
    };
    rows.filter((r) => !parentOf(r)).forEach((r) => walk(r, 0));
    rows.forEach((r) => !seen.has(r.id) && walk(r, 0));
    return out;
  })();
  const visible = schema.properties.filter((p) => !view.hiddenProperties.includes(p.id));
  const titleHidden = view.hiddenProperties.includes("title");
  const widthOf = (id: string, fallback: number) => view.widths?.[id] ?? fallback;
  // Drag a column header's right edge to make it any width (no minimum beyond 48px).
  const startResize = (e: React.PointerEvent, id: string, current: number) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const th = (e.currentTarget as HTMLElement).parentElement!;
    let w = current;
    const move = (ev: PointerEvent) => {
      w = Math.max(48, Math.round(current + ev.clientX - x0));
      th.style.width = th.style.minWidth = th.style.maxWidth = `${w}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSchema(updateView(schema, view.id, { widths: { ...view.widths, [id]: w } }));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const sized = (id: string, fallback: number) => {
    const w = widthOf(id, fallback);
    return { width: w, minWidth: w, maxWidth: w };
  };
  const [focusRow, setFocusRow] = useState<string | null>(null);

  const addProperty = (anchor: HTMLElement) => {
    const prop = newProperty(schema);
    setSchema({ ...schema, properties: [...schema.properties, prop] });
    setMenu({ prop, anchor });
  };

  return (
    <div className="table-wrap">
      <table className={`db-table ${view.wrap ? "wrap" : ""}`}>
        <thead>
          <tr>
            {view.rowNumbers && <th className="col-num">#</th>}
            {titleHidden ? (
              !dbApi.simple && <th className="col-open" />
            ) : (
              <th className="col-title" style={sized("title", 300)}>
                <span className="th-inner">
                  <PropIcon type="title" /> Name
                </span>
                <span className="col-resize" onPointerDown={(e) => startResize(e, "title", widthOf("title", 300))} />
              </th>
            )}
            {visible.map((p) => (
              <th key={p.id} style={sized(p.id, 190)}>
                {fixedColumns ? (
                  <span className="th-inner" title={combined ? "Edit this column in its own database" : "Unlock to edit columns"}>
                    <PropIcon type={p.type} /> <span className="th-name">{p.name}</span>
                  </span>
                ) : (
                  <button className="th-inner th-btn" onClick={(e) => setMenu({ prop: p, anchor: e.currentTarget })}>
                    <PropIcon type={p.type} /> <span className="th-name">{p.name}</span>
                  </button>
                )}
                <span className="col-resize" onPointerDown={(e) => startResize(e, p.id, widthOf(p.id, 190))} />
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
          {display.map(({ row: r, depth, kids }, i) => (
            <tr key={r.id} style={ruleColor(r, view.colorRules, schema) ? { background: tint(ruleColor(r, view.colorRules, schema)!) } : undefined}>
              {view.rowNumbers && <td className="col-num">{i + 1}</td>}
              {titleHidden ? (
                !dbApi.simple && (
                  <td className="col-open">
                    <a className="open-only" href={pageHref(r.id)} title={r.title || "Open"}>
                      <ArrowUpRight size={14} />
                    </a>
                  </td>
                )
              ) : (
              <td className="col-title">
                <div className="title-cell" style={depth ? { paddingLeft: depth * 22 } : undefined}>
                  {parentProp && (
                    <button
                      className={`tree-toggle ${kids && !folded.has(r.id) ? "open" : ""} ${kids ? "" : "hidden"}`}
                      aria-label={folded.has(r.id) ? "Show sub-items" : "Hide sub-items"}
                      onClick={() =>
                        setFolded((f) => {
                          const n = new Set(f);
                          if (n.has(r.id)) n.delete(r.id);
                          else n.add(r.id);
                          return n;
                        })
                      }
                    >
                      <ChevronRight size={13} />
                    </button>
                  )}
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
                    {parentProp && (
                      <button
                        className="row-action icon"
                        title="Add a sub-item"
                        onClick={() => {
                          const made = addRow({ [parentProp.id]: [r.id] });
                          setFolded((f) => {
                            const n = new Set(f);
                            n.delete(r.id);
                            return n;
                          });
                          setFocusRow(made.id);
                        }}
                      >
                        <Plus size={13} />
                      </button>
                    )}
                    {!dbApi.simple && (
                      <a className="row-action" href={pageHref(r.id)} title="Open as page">
                        <ArrowUpRight size={13} /> Open
                      </a>
                    )}
                    <button className="row-action icon" title="Duplicate" onClick={() => duplicate(r.id)}>
                      <Copy size={13} />
                    </button>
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
                    multiline={view.wrap}
                    {...(p.type === "timer" && !combined ? timerProps(r.id, p) : {})}
                    {...(p.type === "button" && !combined ? buttonProps(r.id, p) : {})}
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
        <tfoot>
          <tr className="calc-row">
            {view.rowNumbers && <td className="col-num" />}
            {titleHidden ? (
              !dbApi.simple && <td className="col-open" />
            ) : (
              <CalcCell
                kind="text"
                fn={view.calculations?.title}
                values={rows.map((r) => r.title)}
                readOnly={locked}
                onPick={(fn) => setSchema(updateView(schema, view.id, { calculations: withCalc(view, "title", fn) }))}
              />
            )}
            {visible.map((p) => (
              <CalcCell
                key={p.id}
                kind={p.type === "timer" ? "timer" : effectiveType(p)}
                fn={view.calculations?.[p.id]}
                values={rows.map((r) => r.props[p.id] ?? null)}
                prop={p}
                readOnly={locked}
                onPick={(fn) => setSchema(updateView(schema, view.id, { calculations: withCalc(view, p.id, fn) }))}
              />
            ))}
            <td />
          </tr>
        </tfoot>
      </table>
      <button
        className="add-row"
        onClick={() => {
          const row = addRow(prefillFromFilters(view, dbApi.contextPageId));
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

const CALC_SHORT: Record<RollupFn, string> = {
  show: "Show",
  count: "Count",
  count_values: "Values",
  count_empty: "Empty",
  count_unique: "Unique",
  percent_empty: "Empty",
  percent_not_empty: "Not empty",
  sum: "Sum",
  average: "Average",
  median: "Median",
  min: "Min",
  max: "Max",
  range: "Range",
  variance: "Variance",
  stdev: "Std dev",
  earliest: "Earliest",
  latest: "Latest",
  date_range: "Date range",
  checked: "Checked",
  unchecked: "Unchecked",
  percent_checked: "Checked",
};
const CALC_LONG: Partial<Record<RollupFn, string>> = {
  count: "Count all",
  count_values: "Count values",
  count_empty: "Count empty",
  count_unique: "Count unique values",
  percent_empty: "Percent empty",
  percent_not_empty: "Percent not empty",
  range: "Range (max − min)",
  variance: "Variance (sample)",
  stdev: "Standard deviation (sample)",
  date_range: "Date range (days)",
  percent_checked: "Percent checked",
};

function withCalc(view: View, id: string, fn: RollupFn | null) {
  const next = { ...view.calculations };
  if (fn) next[id] = fn;
  else delete next[id];
  return next;
}

/** How a column summary reads: "Sum 1,250", "Earliest Dec 3", "Checked 40%". */
export function showCalc(fn: RollupFn, v: PropertyValue, kind: string): string {
  if (v === null || v === undefined || v === "") return "–";
  if (fn.startsWith("percent")) return `${v}%`;
  if ((fn === "earliest" || fn === "latest") && typeof v === "string") return formatDate(v);
  if (fn === "date_range") return `${v} day${v === 1 ? "" : "s"}`;
  if (kind === "timer" && typeof v === "number" && !fn.startsWith("count") && fn !== "variance") return formatDuration(v);
  return typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(v);
}

/** One cell of the table's bottom row: pick a summary for the column (sum, average, …). */
function CalcCell({
  kind,
  fn,
  values,
  prop,
  readOnly,
  onPick,
}: {
  kind: string;
  fn: RollupFn | undefined;
  values: PropertyValue[];
  prop?: Property;
  readOnly?: boolean;
  onPick: (fn: RollupFn | null) => void;
}) {
  const pop = usePopover();
  const choices = summariesFor(kind);
  const result = fn ? summarize(fn, values, prop ?? null) : null;
  return (
    <td className={`calc-cell ${fn ? "set" : ""}`}>
      <button className="calc-btn" disabled={readOnly} onClick={(e) => pop.toggle(e.currentTarget)}>
        {fn ? (
          <>
            <span className="calc-label">{CALC_SHORT[fn]}</span> {showCalc(fn, result, kind)}
          </>
        ) : (
          <span className="calc-empty">
            Calculate <ChevronDown size={12} />
          </span>
        )}
      </button>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={230}>
          <div className="menu-list">
            {[null, ...choices].map((c) => (
              <button
                key={c ?? "none"}
                className="menu-item"
                onClick={() => {
                  onPick(c);
                  pop.close();
                }}
              >
                <span className="menu-label">{c ? (CALC_LONG[c] ?? CALC_SHORT[c]) : "None"}</span>
                {(fn ?? null) === c && <Check size={13} />}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </td>
  );
}

/** A new row made inside a filtered view should still show up in that view. */
export function prefillFromFilters(view: View, pageId?: string | null) {
  const props: Record<string, string | boolean | string[]> = {};
  for (const f of view.filters) {
    if (f.propertyId === "title") continue;
    // A new row in "tasks of this page" is linked to this page.
    if (f.op === "contains" && f.value === "@page" && pageId) props[f.propertyId] = [pageId];
    else if (f.op === "is" && f.value && !f.value.startsWith("$var:")) props[f.propertyId] = f.value;
    if (f.op === "checked") props[f.propertyId] = true;
  }
  return props;
}
