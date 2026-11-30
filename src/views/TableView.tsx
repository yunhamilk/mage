import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Copy, GripVertical, Pencil, Plus, Trash2, X } from "lucide-react";
import { reorder } from "../lib/reorder.ts";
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

  // ----- Selecting rows (tick the box at the left; shift-click selects a range) -----
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchorRow = useRef<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const order = display.map((d) => d.row.id);
  const selectedIds = order.filter((id) => selected.has(id));
  const clearSelection = () => setSelected(new Set());
  const toggleRow = (id: string, shift: boolean) => {
    const from = anchorRow.current; // read now: the update below runs later
    setSelected((prev) => {
      const next = new Set(prev);
      const a = from ? order.indexOf(from) : -1;
      const b = order.indexOf(id);
      if (shift && a >= 0 && b >= 0) for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x);
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchorRow.current = id;
  };
  const trashSelected = async () => {
    const ids = selectedIds;
    clearSelection();
    for (const id of ids) await useStore.getState().trash(id);
  };
  useEffect(() => {
    if (!selectedIds.length) return;
    // Typing in a box (but not ticking a checkbox) keeps Delete/Backspace for the text.
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable || /^(TEXTAREA|SELECT)$/.test(t.tagName) || (t instanceof HTMLInputElement && t.type !== "checkbox"));
    const key = (e: KeyboardEvent) => {
      if (document.querySelector(".popover, .modal-backdrop")) return; // Esc closes the menu first
      if (e.key === "Escape") clearSelection();
      else if ((e.key === "Delete" || e.key === "Backspace") && !typing(e.target)) {
        e.preventDefault();
        void trashSelected();
      }
    };
    // Clicking somewhere else (not in this table, its bar or a menu) lets go of the selection.
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!wrapRef.current?.parentElement?.contains(t) && !t.closest?.(".popover, .modal-backdrop")) clearSelection();
    };
    // Listen early: the text editor's menus stop Esc from reaching the window.
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", down);
    };
  });

  // ----- Dragging rows by their handle (⋮⋮) to a new place -----
  const tableRef = useRef<HTMLTableElement>(null);
  const [drag, setDrag] = useState<{ ids: string[]; over: string | null; side: "before" | "after" } | null>(null);
  const dropRows = (ids: string[], over: string, side: "before" | "after") => {
    if (ids.includes(over)) return;
    if (view.sorts.length) {
      if (!confirm("This view is sorted, so rows can't be placed by hand. Remove the sort and keep rows where you drag them?")) return;
      setSchema(updateView(schema, view.id, { sorts: [] }));
    }
    const changes = reorder(display.map((d) => ({ id: d.row.id, position: d.row.position })), ids, over, side);
    for (const [id, position] of changes) useStore.getState().update(id, { position });
  };
  const startDrag = (e: React.PointerEvent, rowId: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const ids = selected.has(rowId) ? selectedIds : [rowId];
    let state: { ids: string[]; over: string | null; side: "before" | "after" } = { ids, over: null, side: "before" };
    setDrag(state);
    document.body.classList.add("row-dragging");
    const scroller = scrollParent(tableRef.current);
    let x = e.clientX;
    let y = e.clientY;
    const locate = () => {
      const tr = document.elementFromPoint(x, y)?.closest("tr[data-row-id]") as HTMLElement | null;
      if (!tr || !tableRef.current?.contains(tr)) return;
      const box = tr.getBoundingClientRect();
      state = { ids, over: tr.dataset.rowId ?? null, side: y < box.top + box.height / 2 ? "before" : "after" };
      setDrag(state);
    };
    const move = (ev: PointerEvent) => {
      x = ev.clientX;
      y = ev.clientY;
      locate();
    };
    // Near the top or bottom edge, scroll so rows further away can be reached.
    const timer = setInterval(() => {
      const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
      const bottom = scroller === document.scrollingElement ? window.innerHeight : scroller.getBoundingClientRect().bottom;
      if (y < top + 48) scroller.scrollBy(0, -14);
      else if (y > bottom - 48) scroller.scrollBy(0, 14);
      else return;
      locate();
    }, 30);
    const end = (drop: boolean) => {
      clearInterval(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
      document.body.classList.remove("row-dragging");
      setDrag(null);
      if (drop && state.over) dropRows(state.ids, state.over, state.side);
    };
    const up = () => end(true);
    const key = (ev: KeyboardEvent) => ev.key === "Escape" && end(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
  };

  const addProperty = (anchor: HTMLElement) => {
    const prop = newProperty(schema);
    setSchema({ ...schema, properties: [...schema.properties, prop] });
    setMenu({ prop, anchor });
  };

  const allOn = order.length > 0 && selectedIds.length === order.length;
  return (
    <>
    {selectedIds.length > 0 && (
      <div className="bulk-anchor">
        <BulkBar ids={selectedIds} dbApi={dbApi} onClear={clearSelection} onDelete={() => void trashSelected()} />
      </div>
    )}
    <div className="table-wrap" ref={wrapRef}>
      <table ref={tableRef} className={`db-table ${view.wrap ? "wrap" : ""} ${drag ? "dragging" : ""}`}>
        <thead>
          <tr>
            <th className="col-select">
              <span className={`row-gutter ${selectedIds.length ? "on" : ""}`}>
                <input
                  type="checkbox"
                  className="checkbox"
                  aria-label="Select all rows"
                  checked={allOn}
                  ref={(el) => {
                    if (el) el.indeterminate = selectedIds.length > 0 && !allOn;
                  }}
                  onChange={() => setSelected(allOn ? new Set() : new Set(order))}
                />
              </span>
            </th>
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
            <tr
              key={r.id}
              data-row-id={r.id}
              className={[
                selected.has(r.id) ? "selected" : "",
                drag?.ids.includes(r.id) ? "drag-src" : "",
                drag?.over === r.id && !drag.ids.includes(r.id) ? `drop-${drag.side}` : "",
              ].join(" ")}
              style={ruleColor(r, view.colorRules, schema) ? { background: tint(ruleColor(r, view.colorRules, schema)!) } : undefined}
            >
              <td className="col-select">
                <span className={`row-gutter ${selected.has(r.id) ? "on" : ""}`}>
                  <button
                    className="row-grip"
                    title={view.sorts.length ? "Drag to move (the view is sorted: you'll be asked to remove the sort)" : "Drag to move"}
                    aria-label="Drag to move"
                    onPointerDown={(e) => startDrag(e, r.id)}
                  >
                    <GripVertical size={14} />
                  </button>
                  <input
                    type="checkbox"
                    className="checkbox"
                    aria-label="Select row"
                    checked={selected.has(r.id)}
                    onClick={(e) => toggleRow(r.id, e.shiftKey)}
                    onChange={() => {}}
                  />
                </span>
              </td>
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
                <td key={p.id} className={`cell-${p.type}`} data-files-prop={p.type === "files" ? p.id : undefined}>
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
            <td className="col-select" />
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
    </>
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

/** The closest part of the page that scrolls up and down (to scroll while dragging). */
function scrollParent(el: HTMLElement | null): Element {
  for (let e = el?.parentElement; e; e = e.parentElement) {
    const o = getComputedStyle(e).overflowY;
    if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e;
  }
  return document.scrollingElement ?? document.documentElement;
}

/** Shown while rows are selected: change a column for all of them, duplicate or delete them. */
function BulkBar({ ids, dbApi, onClear, onDelete }: { ids: string[]; dbApi: DatabaseApi; onClear: () => void; onDelete: () => void }) {
  const editPop = usePopover();
  return (
    <div className="bulk-bar">
      <span className="bulk-count">
        {ids.length} selected
      </span>
      <button className="tool-btn" onClick={(e) => editPop.toggle(e.currentTarget)}>
        <Pencil size={14} /> Edit
      </button>
      <button
        className="tool-btn"
        onClick={() => {
          for (const id of ids) duplicate(id);
          onClear();
        }}
      >
        <Copy size={14} /> Duplicate
      </button>
      <button className="tool-btn danger" onClick={onDelete} title="Delete (moves them to Trash)">
        <Trash2 size={14} /> Delete
      </button>
      <span className="spacer" />
      <span className="muted small bulk-hint">Esc to clear</span>
      <button className="icon-btn sm" onClick={onClear} aria-label="Clear selection" title="Clear selection">
        <X size={14} />
      </button>
      {editPop.anchor && (
        <Popover anchor={editPop.anchor} onClose={editPop.close} width={320}>
          <BulkEdit ids={ids} dbApi={dbApi} onDone={editPop.close} />
        </Popover>
      )}
    </div>
  );
}

/** "Set [Status] to [Done]" for every selected row. */
function BulkEdit({ ids, dbApi, onDone }: { ids: string[]; dbApi: DatabaseApi; onDone: () => void }) {
  const props = dbApi.schema.properties.filter((p) => !["formula", "rollup", "button", "timer"].includes(p.type));
  const [propId, setPropId] = useState(props[0]?.id ?? "title");
  const [value, setValue] = useState<PropertyValue>(null);
  const prop = props.find((p) => p.id === propId);
  return (
    <div className="bulk-edit">
      <div className="menu-hint">Set</div>
      <select
        className="select sm"
        value={propId}
        onChange={(e) => {
          setPropId(e.target.value);
          setValue(null);
        }}
      >
        <option value="title">Name</option>
        {props.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <div className="menu-hint">to</div>
      <div className="bulk-value">
        {prop ? (
          <PropValue prop={prop} value={value} variant="panel" onChange={setValue} onAddOption={(name) => dbApi.addOption(prop.id, name)} />
        ) : (
          <input className="input sm" value={String(value ?? "")} placeholder="Name" onChange={(e) => setValue(e.target.value)} />
        )}
      </div>
      <button
        className="btn primary sm"
        onClick={() => {
          for (const id of ids) dbApi.setValue(id, propId, value);
          onDone();
        }}
      >
        Apply to {ids.length} row{ids.length === 1 ? "" : "s"}
      </button>
    </div>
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
