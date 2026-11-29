import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  CalendarDays,
  Copy,
  Eye,
  EyeOff,
  ListFilter,
  Plus,
  Settings2,
  SquareKanban,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import type { Filter, FilterOp, Property, View, ViewType } from "../lib/types.ts";
import { TITLE, queryRows } from "../lib/query.ts";
import { updateView } from "../lib/schemaOps.ts";
import { makeView, newId } from "../lib/templates.ts";
import { navigate, pageHref } from "../lib/router.ts";
import { today } from "../lib/dates.ts";
import { MenuItem, Popover, usePopover } from "../components/Popover.tsx";
import { PropIcon } from "../components/PropIcon.tsx";
import { useDatabase, type DatabaseApi } from "../components/useDatabase.ts";
import { TableView, prefillFromFilters } from "./TableView.tsx";
import { BoardView } from "./BoardView.tsx";
import { CalendarView } from "./CalendarView.tsx";

const VIEW_ICONS: Record<ViewType, typeof Table2> = {
  table: Table2,
  board: SquareKanban,
  calendar: CalendarDays,
};
const VIEW_NAMES: Record<ViewType, string> = { table: "Table", board: "Board", calendar: "Calendar" };

// Which view tab you last had open, per database (remembered in this browser).
const viewKey = (dbId: string) => `notebook.view.${dbId}`;
function readView(dbId: string) {
  try {
    return localStorage.getItem(viewKey(dbId));
  } catch {
    return null;
  }
}
function writeView(dbId: string, id: string) {
  try {
    localStorage.setItem(viewKey(dbId), id);
  } catch {
    /* ignore */
  }
}

export function DatabaseView({ dbId }: { dbId: string }) {
  const dbApi = useDatabase(dbId);
  const { schema, rows, setSchema } = dbApi;
  const [activeId, setActiveId] = useState<string | null>(() => readView(dbId));
  const view = schema.views.find((v) => v.id === activeId) ?? schema.views[0];
  const shown = useMemo(
    () => (view ? queryRows(rows, schema, view.filters, view.sorts) : []),
    [rows, schema, view],
  );
  const select = (id: string) => {
    setActiveId(id);
    writeView(dbId, id);
  };

  if (!view) return null;
  const setView = (patch: Partial<View>) => setSchema(updateView(schema, view.id, patch));

  return (
    <div className="database">
      <ViewTabs dbApi={dbApi} active={view} onSelect={select} />
      <Toolbar dbApi={dbApi} view={view} setView={setView} />
      {view.type === "table" && <TableView view={view} rows={shown} dbApi={dbApi} />}
      {view.type === "board" && <BoardView view={view} rows={shown} dbApi={dbApi} />}
      {view.type === "calendar" && <CalendarView view={view} rows={shown} dbApi={dbApi} />}
    </div>
  );
}

function ViewTabs({
  dbApi,
  active,
  onSelect,
}: {
  dbApi: DatabaseApi;
  active: View;
  onSelect: (id: string) => void;
}) {
  const { schema, setSchema } = dbApi;
  const addPop = usePopover();
  const tabPop = usePopover();

  const add = (type: ViewType) => {
    const date = schema.properties.find((p) => p.type === "date");
    const group = schema.properties.find((p) => p.type === "status" || p.type === "select");
    const v = makeView(type, VIEW_NAMES[type], {
      ...(type === "calendar" ? { dateProperty: date?.id, showGoogleEvents: true } : {}),
      ...(type === "board" ? { groupBy: group?.id } : {}),
    });
    setSchema({ ...schema, views: [...schema.views, v] });
    onSelect(v.id);
    addPop.close();
  };

  return (
    <div className="view-tabs">
      {schema.views.map((v) => {
        const Icon = VIEW_ICONS[v.type];
        const isActive = v.id === active.id;
        return (
          <button
            key={v.id}
            className={`view-tab ${isActive ? "active" : ""}`}
            onClick={(e) => (isActive ? tabPop.toggle(e.currentTarget) : onSelect(v.id))}
            title={isActive ? "Click for view options" : undefined}
          >
            <Icon size={14} />
            {v.name || VIEW_NAMES[v.type]}
          </button>
        );
      })}
      <button className="view-tab add" onClick={(e) => addPop.toggle(e.currentTarget)} aria-label="Add a view">
        <Plus size={14} />
      </button>

      {addPop.anchor && (
        <Popover anchor={addPop.anchor} onClose={addPop.close} width={200}>
          <div className="menu-hint">Add a view</div>
          {(Object.keys(VIEW_NAMES) as ViewType[]).map((t) => {
            const Icon = VIEW_ICONS[t];
            return (
              <MenuItem key={t} icon={<Icon size={14} />} onClick={() => add(t)}>
                {VIEW_NAMES[t]}
              </MenuItem>
            );
          })}
        </Popover>
      )}

      {tabPop.anchor && (
        <Popover anchor={tabPop.anchor} onClose={tabPop.close} width={240}>
          <input
            autoFocus
            className="input"
            value={active.name}
            onChange={(e) => setSchema(updateView(schema, active.id, { name: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && tabPop.close()}
          />
          <div className="menu-sep" />
          <MenuItem
            icon={<Copy size={14} />}
            onClick={() => {
              const copy = { ...structuredClone(active), id: newId(), name: `${active.name} copy` };
              setSchema({ ...schema, views: [...schema.views, copy] });
              onSelect(copy.id);
              tabPop.close();
            }}
          >
            Duplicate view
          </MenuItem>
          {schema.views.length > 1 && (
            <MenuItem
              danger
              icon={<Trash2 size={14} />}
              onClick={() => {
                const views = schema.views.filter((v) => v.id !== active.id);
                setSchema({ ...schema, views });
                onSelect(views[0].id);
                tabPop.close();
              }}
            >
              Delete view
            </MenuItem>
          )}
        </Popover>
      )}
    </div>
  );
}

function Toolbar({
  dbApi,
  view,
  setView,
}: {
  dbApi: DatabaseApi;
  view: View;
  setView: (p: Partial<View>) => void;
}) {
  const { schema, addRow } = dbApi;
  const filterPop = usePopover();
  const sortPop = usePopover();
  const propsPop = usePopover();
  const optsPop = usePopover();

  return (
    <div className="db-toolbar">
      <button
        className={`tool-btn ${view.filters.length ? "on" : ""}`}
        onClick={(e) => filterPop.toggle(e.currentTarget)}
      >
        <ListFilter size={14} /> Filter{view.filters.length ? ` · ${view.filters.length}` : ""}
      </button>
      <button
        className={`tool-btn ${view.sorts.length ? "on" : ""}`}
        onClick={(e) => sortPop.toggle(e.currentTarget)}
      >
        <ArrowUpDown size={14} /> Sort{view.sorts.length ? ` · ${view.sorts.length}` : ""}
      </button>
      <button className="tool-btn" onClick={(e) => propsPop.toggle(e.currentTarget)}>
        <Eye size={14} /> Properties
      </button>
      {view.type !== "table" && (
        <button className="tool-btn" onClick={(e) => optsPop.toggle(e.currentTarget)}>
          <Settings2 size={14} /> {view.type === "board" ? "Group" : "Calendar"}
        </button>
      )}
      <span className="spacer" />
      <button
        className="btn primary sm"
        onClick={() => navigate(pageHref(addRow(prefillFromFilters(view)).id))}
      >
        New
      </button>

      {filterPop.anchor && (
        <Popover anchor={filterPop.anchor} onClose={filterPop.close} width={460}>
          <FilterEditor view={view} setView={setView} dbApi={dbApi} />
        </Popover>
      )}

      {sortPop.anchor && (
        <Popover anchor={sortPop.anchor} onClose={sortPop.close} width={360}>
          <div className="editor-list">
            {view.sorts.map((s, i) => (
              <div className="editor-row" key={i}>
                <select
                  className="select"
                  value={s.propertyId}
                  onChange={(e) =>
                    setView({
                      sorts: view.sorts.map((x, j) => (j === i ? { ...x, propertyId: e.target.value } : x)),
                    })
                  }
                >
                  <option value={TITLE}>Name</option>
                  {schema.properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  value={s.direction}
                  onChange={(e) =>
                    setView({
                      sorts: view.sorts.map((x, j) =>
                        j === i ? { ...x, direction: e.target.value as "asc" | "desc" } : x,
                      ),
                    })
                  }
                >
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </select>
                <button
                  className="icon-btn"
                  aria-label="Remove sort"
                  onClick={() => setView({ sorts: view.sorts.filter((_, j) => j !== i) })}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {!view.sorts.length && <div className="menu-empty">No sorts. Rows keep the order you made them in.</div>}
            <MenuItem
              icon={<Plus size={14} />}
              onClick={() => setView({ sorts: [...view.sorts, { propertyId: TITLE, direction: "asc" }] })}
            >
              Add a sort
            </MenuItem>
          </div>
        </Popover>
      )}

      {propsPop.anchor && (
        <Popover anchor={propsPop.anchor} onClose={propsPop.close} width={260}>
          <div className="menu-hint">Shown in this view</div>
          {schema.properties.map((p) => {
            const hidden = view.hiddenProperties.includes(p.id);
            return (
              <MenuItem
                key={p.id}
                icon={<PropIcon type={p.type} />}
                right={hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                onClick={() =>
                  setView({
                    hiddenProperties: hidden
                      ? view.hiddenProperties.filter((h) => h !== p.id)
                      : [...view.hiddenProperties, p.id],
                  })
                }
              >
                <span className={hidden ? "muted" : ""}>{p.name}</span>
              </MenuItem>
            );
          })}
          {!schema.properties.length && (
            <div className="menu-empty">No properties yet. Add one with + in the table header.</div>
          )}
        </Popover>
      )}

      {optsPop.anchor && (
        <Popover anchor={optsPop.anchor} onClose={optsPop.close} width={260}>
          {view.type === "board" && (
            <>
              <div className="menu-hint">Group cards by</div>
              {schema.properties
                .filter((p) => p.type === "select" || p.type === "status")
                .map((p) => (
                  <MenuItem
                    key={p.id}
                    icon={<PropIcon type={p.type} />}
                    active={view.groupBy === p.id}
                    onClick={() => setView({ groupBy: p.id })}
                  >
                    {p.name}
                  </MenuItem>
                ))}
            </>
          )}
          {view.type === "calendar" && (
            <>
              <div className="menu-hint">Show pages by</div>
              {schema.properties
                .filter((p) => p.type === "date")
                .map((p) => (
                  <MenuItem
                    key={p.id}
                    icon={<PropIcon type="date" />}
                    active={view.dateProperty === p.id}
                    onClick={() => setView({ dateProperty: p.id })}
                  >
                    {p.name}
                  </MenuItem>
                ))}
              <div className="menu-sep" />
              <label className="row-toggle pad">
                <input
                  type="checkbox"
                  checked={view.showGoogleEvents !== false}
                  onChange={(e) => setView({ showGoogleEvents: e.target.checked })}
                />
                Show Google Calendar events
              </label>
            </>
          )}
        </Popover>
      )}
    </div>
  );
}

const OPS_BY_TYPE: Record<Property["type"] | "title", FilterOp[]> = {
  title: ["contains", "is", "is_not", "is_empty", "is_not_empty"],
  text: ["contains", "is", "is_not", "is_empty", "is_not_empty"],
  url: ["contains", "is_empty", "is_not_empty"],
  number: ["is", "is_not", "before", "after", "is_empty", "is_not_empty"],
  select: ["is", "is_not", "is_empty", "is_not_empty"],
  status: ["is", "is_not"],
  multi_select: ["contains", "is_not", "is_empty", "is_not_empty"],
  date: ["is", "before", "after", "is_empty", "is_not_empty"],
  checkbox: ["checked", "unchecked"],
};

const OP_LABELS: Record<FilterOp, string> = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  is_empty: "is empty",
  is_not_empty: "is not empty",
  checked: "is checked",
  unchecked: "is not checked",
  before: "is before",
  after: "is after",
};

function opLabel(op: FilterOp, type: string) {
  if (type === "number" && op === "before") return "is less than";
  if (type === "number" && op === "after") return "is greater than";
  if (type === "multi_select" && op === "is_not") return "does not contain";
  return OP_LABELS[op];
}

function FilterEditor({
  view,
  setView,
  dbApi,
}: {
  view: View;
  setView: (p: Partial<View>) => void;
  dbApi: DatabaseApi;
}) {
  const { schema } = dbApi;
  const typeOf = (id: string) =>
    id === TITLE ? "title" : (schema.properties.find((p) => p.id === id)?.type ?? "text");
  const change = (i: number, patch: Partial<Filter>) =>
    setView({ filters: view.filters.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

  return (
    <div className="editor-list">
      {view.filters.map((f, i) => {
        const type = typeOf(f.propertyId);
        const prop = schema.properties.find((p) => p.id === f.propertyId);
        const needsValue = !["is_empty", "is_not_empty", "checked", "unchecked"].includes(f.op);
        return (
          <div className="editor-row" key={f.id}>
            <select
              className="select"
              value={f.propertyId}
              onChange={(e) => {
                const t = typeOf(e.target.value);
                change(i, { propertyId: e.target.value, op: OPS_BY_TYPE[t][0], value: "" });
              }}
            >
              <option value={TITLE}>Name</option>
              {schema.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={f.op}
              onChange={(e) => change(i, { op: e.target.value as FilterOp })}
            >
              {OPS_BY_TYPE[type].map((op) => (
                <option key={op} value={op}>
                  {opLabel(op, type)}
                </option>
              ))}
            </select>
            {needsValue &&
              (prop?.options ? (
                <select
                  className="select"
                  value={f.value ?? ""}
                  onChange={(e) => change(i, { value: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {prop.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              ) : type === "date" ? (
                <select
                  className="select"
                  value={f.value === "today" ? "today" : f.value ? "exact" : ""}
                  onChange={(e) =>
                    change(i, { value: e.target.value === "exact" ? today() : e.target.value })
                  }
                >
                  <option value="">Choose…</option>
                  <option value="today">Today</option>
                  <option value="exact">A specific date</option>
                </select>
              ) : (
                <input
                  className="input"
                  value={f.value ?? ""}
                  placeholder="Value"
                  onChange={(e) => change(i, { value: e.target.value })}
                />
              ))}
            {needsValue && type === "date" && f.value && f.value !== "today" && (
              <input
                type="date"
                className="input"
                value={f.value}
                onChange={(e) => change(i, { value: e.target.value })}
              />
            )}
            <button
              className="icon-btn"
              aria-label="Remove filter"
              onClick={() => setView({ filters: view.filters.filter((_, j) => j !== i) })}
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
      {!view.filters.length && <div className="menu-empty">No filters. Every row is shown.</div>}
      <MenuItem
        icon={<Plus size={14} />}
        onClick={() =>
          setView({
            filters: [...view.filters, { id: newId(), propertyId: TITLE, op: "contains", value: "" }],
          })
        }
      >
        Add a filter
      </MenuItem>
    </div>
  );
}
