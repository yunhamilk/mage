import { useMemo, useState } from "react";
import { TEMPLATE_KEY, isTemplateRow, templatesOf } from "../lib/rowTemplates.ts";
import {
  ArrowUpDown,
  ChevronDown,
  FileText,
  Pencil,
  Star,
  CalendarDays,
  Copy,
  Eye,
  Download,
  ChartColumn,
  ChartGantt,
  Layers,
  LayoutGrid,
  Palette,
  Lock,
  Zap,
  EyeOff,
  ListFilter,
  Plus,
  Settings2,
  SquareKanban,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import type { DatabaseSchema, Filter, FilterOp, PageMeta, Property, PropertyValue, View, ViewType } from "../lib/types.ts";
import { PAGE_REF, TITLE, VAR_PREFIX, queryRows, type QueryContext } from "../lib/query.ts";
import { removeProperty, splitViews, updateView } from "../lib/schemaOps.ts";
import { allFiles, useBlockDragging, useBlockDropZone } from "../components/blockDrag.ts";
import { makeView, newId } from "../lib/templates.ts";
import { today } from "../lib/dates.ts";
import { effectiveType } from "../lib/formula.ts";
import { MenuItem, Popover, usePopover } from "../components/Popover.tsx";
import { PropIcon } from "../components/PropIcon.tsx";
import { useDatabase, type DatabaseApi } from "../components/useDatabase.ts";
import { displayTitle, useStore } from "../store.ts";
import { PageIcon } from "../components/PageIcon.tsx";
import { AutomationsDialog } from "../components/AutomationsDialog.tsx";
import { setSharedValues, sharedValueMap, sharedValues, useSharedValuesVersion } from "../components/sharedFilters.ts";
import { download, fileName, toCsv, toHtml } from "../lib/exporters.ts";
import { printToPdf } from "../components/exportAll.ts";
import { TableView, prefillFromFilters } from "./TableView.tsx";
import { BoardView } from "./BoardView.tsx";
import { CalendarView } from "./CalendarView.tsx";
import { GalleryView } from "./GalleryView.tsx";
import { TimelineView } from "./TimelineView.tsx";
import { ChartView, defaultChart } from "./ChartView.tsx";
import { ColorRules } from "../components/ColorRules.tsx";

const VIEW_ICONS: Record<ViewType, typeof Table2> = {
  table: Table2,
  board: SquareKanban,
  calendar: CalendarDays,
  gallery: LayoutGrid,
  timeline: ChartGantt,
  chart: ChartColumn,
};
const VIEW_NAMES: Record<ViewType, string> = {
  table: "Table",
  board: "Board",
  calendar: "Calendar",
  gallery: "Gallery",
  timeline: "Timeline",
  chart: "Chart",
};

// Which view tab you last had open, per database or per linked placement (remembered in this browser).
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

/**
 * A linked database (shown in a page other than its own) keeps its own views. `views` is null
 * until they're first changed here; until then it shows the database's.
 */
export interface Placement {
  /** Remembers which tab is open here (the block's id). */
  id: string;
  views: View[] | null;
  setViews: (views: View[]) => void;
}

/** `contextPageId`: the page this database is shown inside (for "filter by this page"). */
export function DatabaseView({
  dbId,
  contextPageId = null,
  placement,
}: {
  dbId: string;
  contextPageId?: string | null;
  placement?: Placement;
}) {
  const base = useDatabase(dbId);
  const own = placement ? (placement.views?.length ? placement.views : base.schema.views) : null;
  const dbApi = own
    ? {
        ...base,
        contextPageId,
        schema: { ...base.schema, views: own },
        setSchema: (next: DatabaseSchema) => {
          const out = splitViews(base.schema, own, next);
          if (out.views) placement!.setViews(out.views);
          if (out.database) base.setSchema(out.database);
        },
      }
    : { ...base, contextPageId };
  const viewSlot = placement ? `block.${placement.id}` : dbId;
  const pages = useStore((s) => s.pages);
  const varsVersion = useSharedValuesVersion();
  const ctx: QueryContext = { pageId: contextPageId, vars: sharedValueMap(), pages };
  const { schema, rows, setSchema } = dbApi;
  const [activeId, setActiveId] = useState<string | null>(() => readView(viewSlot) ?? (placement ? readView(dbId) : null));
  // A new combined view starts by choosing its databases; the list stays up until "Done".
  const [choosing, setChoosing] = useState(() => dbApi.combined && !dbApi.sources.length);
  const view = schema.views.find((v) => v.id === activeId) ?? schema.views[0];
  const shown = useMemo(
    () => (view ? queryRows(rows, schema, view.filters, view.sorts, ctx) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, schema, view, contextPageId, pages, varsVersion],
  );
  const select = (id: string) => {
    setActiveId(id);
    writeView(viewSlot, id);
  };

  // Blocks dragged from a page (⠿) can be dropped on this database (see blockDrag.ts): on a Files &
  // media cell, a row or card (into its page), a board column (a new row in that column), or
  // anywhere else (a new row).
  const blockDragging = useBlockDragging();
  const dropZone = useBlockDropZone((under, d) => {
    const root = under.closest<HTMLElement>(".database");
    const rowEl = under.closest<HTMLElement>("[data-row-id]");
    const filesEl = under.closest<HTMLElement>("[data-files-prop]");
    if (rowEl && filesEl && rowEl.contains(filesEl) && allFiles(d))
      return { target: { kind: "files", rowId: rowEl.dataset.rowId!, propId: filesEl.dataset.filesProp! }, el: filesEl };
    if (rowEl) return { target: { kind: "page", pageId: rowEl.dataset.rowId! }, el: rowEl };
    if (dbApi.combined || !root) return null;
    const col = under.closest<HTMLElement>("[data-group-prop]");
    const groupProps: Record<string, PropertyValue> = {};
    if (col) {
      const v = col.dataset.groupValue || "";
      groupProps[col.dataset.groupProp!] = col.dataset.groupKind === "relation" ? (v ? [v] : []) : v || null;
    }
    return {
      target: { kind: "new", dbId, props: { ...(view ? prefillFromFilters(view, contextPageId) : {}), ...groupProps } },
      el: col ?? root,
      label: "Drop to add as a new row",
    };
  });

  if (!view) return null;
  const setView = (patch: Partial<View>) => setSchema(updateView(schema, view.id, patch));


  if (dbApi.combined && (choosing || !dbApi.sources.length)) {
    return (
      <div className="database">
        <div className="combine-empty">
          <h3>Which databases should this view combine?</h3>
          <p className="muted">
            Their rows show up here together. Columns with the same name and type are merged, so a "Due"
            date in each becomes one column you can sort, filter or put on a calendar.
          </p>
          <SourcePicker dbApi={dbApi} />
          <button className="btn primary" disabled={!dbApi.sources.length} onClick={() => setChoosing(false)}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`database ${blockDragging ? "block-drag-active" : ""}`} ref={dropZone}>
      <ViewTabs dbApi={dbApi} active={view} onSelect={select} />
      <Toolbar dbApi={dbApi} view={view} setView={setView} rows={shown} ctx={ctx} />
      {view.type === "table" && <TableView view={view} rows={shown} dbApi={dbApi} />}
      {view.type === "board" && <BoardView view={view} rows={shown} dbApi={dbApi} />}
      {view.type === "calendar" && <CalendarView view={view} rows={shown} dbApi={dbApi} />}
      {view.type === "gallery" && <GalleryView view={view} rows={shown} dbApi={dbApi} />}
      {view.type === "timeline" && <TimelineView view={view} rows={shown} dbApi={dbApi} />}
      {view.type === "chart" && <ChartView view={view} rows={shown} dbApi={dbApi} />}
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
    const date = schema.properties.find((p) => effectiveType(p) === "date");
    const group = schema.properties.find((p) => p.type === "status" || p.type === "select");
    const v = makeView(type, VIEW_NAMES[type], {
      ...(type === "calendar" ? { dateProperty: date?.id, showGoogleEvents: true } : {}),
      ...(type === "board" ? { groupBy: group?.id } : {}),
      ...(type === "timeline" ? { dateProperty: date?.id, zoom: "week" as const } : {}),
      ...(type === "chart" ? { chart: defaultChart(schema) } : {}),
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
            onClick={(e) => (isActive ? !dbApi.locked && tabPop.toggle(e.currentTarget) : onSelect(v.id))}
            title={isActive ? "Click for view options" : undefined}
          >
            <Icon size={14} />
            {v.name || VIEW_NAMES[v.type]}
          </button>
        );
      })}
      <button
        className="view-tab add"
        hidden={dbApi.locked}
        onClick={(e) => addPop.toggle(e.currentTarget)}
        aria-label="Add a view"
      >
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
  rows,
  ctx,
}: {
  dbApi: DatabaseApi;
  view: View;
  setView: (p: Partial<View>) => void;
  rows: PageMeta[];
  ctx: QueryContext;
}) {
  const { schema, locked, combined } = dbApi;
  const [automations, setAutomations] = useState(false);
  const [picking, setPicking] = useState(false);
  const sourcesPop = usePopover();
  const filterPop = usePopover();
  const sortPop = usePopover();
  const propsPop = usePopover();
  const optsPop = usePopover();
  const exportPop = usePopover();
  const colorsPop = usePopover();
  const dateProps = schema.properties.filter((p) => effectiveType(p) === "date");
  const selfRelations = schema.properties.filter((p) => p.type === "relation" && p.relation?.databaseId === dbApi.db?.id);

  if (locked)
    return (
      <div className="db-toolbar">
        <span className="tool-note">
          <Lock size={13} /> Columns and views are locked
        </span>
        <span className="spacer" />
        <NewButton dbApi={dbApi} view={view} />
      </div>
    );

  return (
    <div className="db-toolbar">
      {combined && (
        <button className="tool-btn" onClick={(e) => sourcesPop.toggle(e.currentTarget)}>
          <Layers size={14} /> Sources · {dbApi.sources.length}
        </button>
      )}
      {sourcesPop.anchor && (
        <Popover anchor={sourcesPop.anchor} onClose={sourcesPop.close} width={280}>
          <SourcePicker dbApi={dbApi} />
        </Popover>
      )}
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
      <button className="tool-btn" onClick={(e) => optsPop.toggle(e.currentTarget)}>
        <Settings2 size={14} />{" "}
        {view.type === "board"
          ? "Group"
          : view.type === "calendar"
            ? "Calendar"
            : view.type === "gallery"
              ? "Gallery"
              : view.type === "timeline"
                ? "Timeline"
                : view.type === "chart"
                  ? "Chart"
                  : "Layout"}
      </button>
      <button
        className={`tool-btn ${view.colorRules?.length ? "on" : ""}`}
        onClick={(e) => colorsPop.toggle(e.currentTarget)}
      >
        <Palette size={14} /> Colors{view.colorRules?.length ? ` · ${view.colorRules.length}` : ""}
      </button>
      {!combined && (
        <button
          className={`tool-btn ${schema.automations?.some((a) => a.enabled) ? "on" : ""}`}
          onClick={() => setAutomations(true)}
        >
          <Zap size={14} /> Automations
          {schema.automations?.length ? ` · ${schema.automations.filter((a) => a.enabled).length}` : ""}
        </button>
      )}
      {automations && <AutomationsDialog dbApi={dbApi} onClose={() => setAutomations(false)} />}
      <button className="tool-btn" onClick={(e) => exportPop.toggle(e.currentTarget)}>
        <Download size={14} /> Export
      </button>
      {colorsPop.anchor && (
        <Popover anchor={colorsPop.anchor} onClose={colorsPop.close} width={480}>
          <ColorRules view={view} setView={setView} dbApi={dbApi} FilterEditor={FilterEditor} />
        </Popover>
      )}
      {exportPop.anchor && (
        <Popover anchor={exportPop.anchor} onClose={exportPop.close} width={280}>
          <div className="menu-hint">Export this view ({rows.length} rows)</div>
          <MenuItem
            onClick={() => {
              download(`${fileName(dbApi.db?.title ?? "")}.csv`, toCsv(rows, schema, view), "text/csv");
              exportPop.close();
            }}
          >
            Spreadsheet (.csv)
            <span className="menu-desc">Opens in Excel, Numbers, Google Sheets</span>
          </MenuItem>
          <MenuItem
            onClick={() => {
              const title = dbApi.db?.title || "Untitled";
              download(`${fileName(title)}.html`, toHtml(title, rows, schema, view), "text/html");
              exportPop.close();
            }}
          >
            Web page (.html)
            <span className="menu-desc">Share it, or put it on any website to embed</span>
          </MenuItem>
          <MenuItem
            onClick={() => {
              exportPop.close();
              setTimeout(printToPdf, 50);
            }}
          >
            PDF
            <span className="menu-desc">Choose "Save as PDF" in the print window</span>
          </MenuItem>
        </Popover>
      )}
      <span className="spacer" />
      <NewButton dbApi={dbApi} view={view} />

      {filterPop.anchor && (
        <Popover anchor={filterPop.anchor} onClose={filterPop.close} width={480}>
          <FilterEditor view={view} setView={setView} dbApi={dbApi} inPage={Boolean(ctx.pageId)} />
          <SharedValuesEditor />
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
                  {schema.properties.filter((p) => p.type !== "button" && p.type !== "files").map((p) => (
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
        <Popover anchor={propsPop.anchor} onClose={propsPop.close} width={280}>
          {picking ? (
            <PropertyCleanup dbApi={dbApi} onDone={() => setPicking(false)} />
          ) : (
          <>
          <div className="menu-hint">Shown in this view</div>
          <MenuItem
            icon={<PropIcon type="title" />}
            right={view.hiddenProperties.includes(TITLE) ? <EyeOff size={14} /> : <Eye size={14} />}
            onClick={() =>
              setView({
                hiddenProperties: view.hiddenProperties.includes(TITLE)
                  ? view.hiddenProperties.filter((h) => h !== TITLE)
                  : [...view.hiddenProperties, TITLE],
              })
            }
          >
            <span className={view.hiddenProperties.includes(TITLE) ? "muted" : ""}>Name</span>
          </MenuItem>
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
          {schema.properties.length > 0 && !combined && (
            <>
              <div className="menu-sep" />
              <MenuItem icon={<Trash2 size={14} />} onClick={() => setPicking(true)}>
                Delete several properties…
              </MenuItem>
            </>
          )}
          </>
          )}
        </Popover>
      )}

      {optsPop.anchor && (
        <Popover anchor={optsPop.anchor} onClose={optsPop.close} width={310}>
          {view.type === "board" && (
            <>
              <div className="menu-hint">Group cards by</div>
              {schema.properties
                .filter((p) => p.type === "select" || p.type === "status" || p.type === "relation")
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
          {view.type === "table" && (
            <div className="view-opts">
              {(
                [
                  ["rowNumbers", "Show row numbers (1, 2, 3…)"],
                  ["wrap", "Wrap text (several lines, bullet points)"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="row-toggle pad">
                  <input type="checkbox" checked={view[key] === true} onChange={(e) => setView({ [key]: e.target.checked })} />
                  {label}
                </label>
              ))}
              {!combined && (
                <label className="opt-row">
                  <span>Sub-items</span>
                  <select
                    className="select sm"
                    value={view.subItems ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v !== "__new") return setView({ subItems: v || undefined });
                      // Make a "Parent item" ↔ "Sub-items" pair of links inside this database.
                      const dbId = dbApi.db!.id;
                      const parent: Property = { id: newId(), name: "Parent item", type: "relation", relation: { databaseId: dbId } };
                      const children: Property = { id: newId(), name: "Sub-items", type: "relation", relation: { databaseId: dbId, reverseId: parent.id } };
                      parent.relation!.reverseId = children.id;
                      const next = updateView({ ...schema, properties: [...schema.properties, parent, children] }, view.id, {
                        subItems: parent.id,
                        hiddenProperties: [...view.hiddenProperties, parent.id],
                      });
                      dbApi.setSchema(next);
                    }}
                  >
                    <option value="">Off</option>
                    {schema.properties
                      .filter((p) => p.type === "relation" && p.relation?.databaseId === dbApi.db?.id)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          Nested by "{p.name}"
                        </option>
                      ))}
                    <option value="__new">Set up sub-items…</option>
                  </select>
                </label>
              )}
              <p className="menu-desc pad">Drag the edge of a column's header to change its width.</p>
              {view.widths && Object.keys(view.widths).length > 0 && (
                <button className="link-btn pad" onClick={() => setView({ widths: undefined })}>
                  Reset column widths
                </button>
              )}
            </div>
          )}
          {view.type === "timeline" && (
            <div className="view-opts">
              <PropSelect label="Starts" value={view.dateProperty} options={dateProps} onChange={(v) => setView({ dateProperty: v })} />
              <PropSelect label="Ends" value={view.endProperty} options={dateProps} empty="Same day" onChange={(v) => setView({ endProperty: v || undefined })} />
              <PropSelect
                label="Blocked by"
                value={view.dependencies}
                options={selfRelations}
                empty="No arrows"
                extra={dbApi.combined ? undefined : ["__new", 'Add a "Blocked by" column…']}
                onChange={(v) => {
                  if (v !== "__new") return setView({ dependencies: v || undefined });
                  const blockedBy: Property = { id: newId(), name: "Blocked by", type: "relation", relation: { databaseId: dbApi.db!.id } };
                  const blocking: Property = { id: newId(), name: "Blocking", type: "relation", relation: { databaseId: dbApi.db!.id, reverseId: blockedBy.id } };
                  blockedBy.relation!.reverseId = blocking.id;
                  dbApi.setSchema(updateView({ ...schema, properties: [...schema.properties, blockedBy, blocking] }, view.id, { dependencies: blockedBy.id }));
                }}
              />
              <p className="menu-desc pad">Drag bars to move them; drag their ends to change dates. ⌘ + scroll zooms.</p>
            </div>
          )}
          {view.type === "chart" && (
            <ChartOptions view={view} schema={schema} setView={setView} />
          )}
          {view.type === "gallery" && (
            <div className="view-opts">
              <label className="opt-row">
                <span>Card preview</span>
                <select
                  className="select sm"
                  value={view.cardPreview ?? "content"}
                  onChange={(e) => setView({ cardPreview: e.target.value as View["cardPreview"] })}
                >
                  <option value="content">Page image or text</option>
                  <option value="none">None</option>
                </select>
              </label>
              <div className="opt-row">
                <span>Card size</span>
                <div className="segmented small">
                  {(["small", "medium", "large"] as const).map((sz) => (
                    <button key={sz} className={(view.cardSize ?? "medium") === sz ? "active" : ""} onClick={() => setView({ cardSize: sz })}>
                      {sz[0].toUpperCase() + sz.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="opt-row">
                <span>Layout</span>
                <div className="segmented small">
                  {(["grid", "waterfall"] as const).map((l) => (
                    <button key={l} className={(view.galleryLayout ?? "grid") === l ? "active" : ""} onClick={() => setView({ galleryLayout: l })}>
                      {l === "grid" ? "Grid" : "Waterfall"}
                    </button>
                  ))}
                </div>
              </div>
              <label className="opt-row">
                <span>Group by</span>
                <select className="select sm" value={view.groupBy ?? ""} onChange={(e) => setView({ groupBy: e.target.value || undefined })}>
                  <option value="">Nothing</option>
                  {schema.properties
                    .filter((p) => p.type === "select" || p.type === "status")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              {(
                [
                  ["hideIcons", "Hide page icons"],
                  ["detailsOnHover", "Show details only on hover"],
                  ["hideNew", 'Hide the "New" buttons'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="row-toggle pad">
                  <input type="checkbox" checked={view[key] === true} onChange={(e) => setView({ [key]: e.target.checked })} />
                  {label}
                </label>
              ))}
            </div>
          )}
          {view.type === "calendar" && (
            <>
              <div className="menu-hint">Show pages by</div>
              {schema.properties
                .filter((p) => effectiveType(p) === "date")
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
              <PropSelect label="Ends" value={view.endProperty} options={dateProps.filter((p) => p.id !== view.dateProperty)} empty="Same day" onChange={(v) => setView({ endProperty: v || undefined })} />
              <label className="opt-row">
                <span>Weeks start on</span>
                <select className="select sm" value={view.weekStart ?? 0} onChange={(e) => setView({ weekStart: Number(e.target.value) as 0 | 1 })}>
                  <option value={0}>Sunday</option>
                  <option value={1}>Monday</option>
                </select>
              </label>
              <label className="row-toggle pad">
                <input type="checkbox" checked={view.hideWeekends === true} onChange={(e) => setView({ hideWeekends: e.target.checked })} />
                Hide weekends
              </label>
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

const effectiveTypeOf = (p: Property | undefined) => (p ? effectiveType(p) : "text");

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
  formula: ["contains", "is", "is_not", "is_empty", "is_not_empty"],
  relation: ["contains", "is_not", "is_empty", "is_not_empty"],
  rollup: ["is", "before", "after", "is_empty", "is_not_empty"],
  timer: ["before", "after", "is_empty", "is_not_empty"],
  files: ["contains", "is_empty", "is_not_empty"],
  button: [],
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
  inPage = false,
}: {
  view: View;
  setView: (p: Partial<View>) => void;
  dbApi: DatabaseApi;
  inPage?: boolean;
}) {
  const shared = sharedValues();
  const pagesNow = useStore.getState().pages;
  const relationChoices = (p: Property) =>
    Object.values(pagesNow)
      .filter((r) => r.parentId === p.relation?.databaseId && !r.trashedAt && !isTemplateRow(r))
      .map((r) => ({ id: r.id, name: r.title || "Untitled" }));
  const { schema } = dbApi;
  const typeOf = (id: string) =>
    id === TITLE ? "title" : effectiveTypeOf(schema.properties.find((p) => p.id === id));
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
              {schema.properties.filter((p) => p.type !== "button").map((p) => (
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
              (prop?.options || prop?.type === "relation" ? (
                <select
                  className="select"
                  value={f.value ?? ""}
                  onChange={(e) => change(i, { value: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {prop.type === "relation" && (
                    <option value={PAGE_REF}>{inPage ? "This page" : "This page (when shown inside a page)"}</option>
                  )}
                  {(prop.options ?? relationChoices(prop)).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                  {shared.length > 0 && (
                    <optgroup label="Shared values">
                      {shared.map((v) => (
                        <option key={v.id} value={VAR_PREFIX + v.id}>
                          {v.name} ({v.value || "empty"})
                        </option>
                      ))}
                    </optgroup>
                  )}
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
              ) : f.value?.startsWith(VAR_PREFIX) ? (
                <select className="select" value={f.value} onChange={(e) => change(i, { value: e.target.value })}>
                  <option value="">Type a value instead</option>
                  {shared.map((v) => (
                    <option key={v.id} value={VAR_PREFIX + v.id}>
                      {v.name} ({v.value || "empty"})
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <input
                    className="input"
                    value={f.value ?? ""}
                    placeholder="Value"
                    onChange={(e) => change(i, { value: e.target.value })}
                  />
                  {shared.length > 0 && (
                    <select
                      className="select narrow"
                      value=""
                      title="Use a shared value"
                      onChange={(e) => e.target.value && change(i, { value: e.target.value })}
                    >
                      <option value="">Shared…</option>
                      {shared.map((v) => (
                        <option key={v.id} value={VAR_PREFIX + v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  )}
                </>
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

/**
 * "New", and next to it ▾: start a row from one of the database's templates, a blank page, or
 * make a new template (a page whose properties and content new rows can start with).
 */
function NewButton({ dbApi, view }: { dbApi: DatabaseApi; view: View }) {
  const pop = usePopover();
  const pages = useStore((s) => s.pages);
  const dbId = dbApi.db?.id ?? "";
  const templates = dbApi.combined ? [] : templatesOf(pages, dbId);
  const def = templates.some((t) => t.id === dbApi.schema.defaultTemplate) ? dbApi.schema.defaultTemplate : undefined;
  const make = (templateId?: string | null) => {
    const row = dbApi.addRow(prefillFromFilters(view, dbApi.contextPageId), "", templateId);
    if (templateId !== undefined || def) window.location.hash = `/p/${row.id}`;
    else dbApi.open(row.id);
  };
  const setDefault = (id: string | undefined) => {
    const s = useStore.getState().pages[dbId]?.schema;
    if (s) useStore.getState().update(dbId, { schema: { ...s, defaultTemplate: id } });
  };
  const newTemplate = () => {
    const t = useStore.getState().create({ parentId: dbId, title: "", props: { [TEMPLATE_KEY]: true } });
    window.location.hash = `/p/${t.id}`;
  };
  return (
    <span className="split-btn" hidden={view.hideNew}>
      <button className="btn primary sm" title={def ? `New, from the "${displayTitle(pages[def])}" template` : undefined} onClick={() => make()}>
        New
      </button>
      {!dbApi.combined && (
        <button className="btn primary sm split-more" aria-label="Templates" title="Templates" onClick={(e) => pop.toggle(e.currentTarget)}>
          <ChevronDown size={14} />
        </button>
      )}
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={290} align="end">
          <div className="menu-hint">Templates</div>
          {templates.map((t) => (
            <div className="template-row" key={t.id}>
              <button
                className="menu-item"
                onClick={() => {
                  pop.close();
                  make(t.id);
                }}
              >
                <span className="menu-icon">
                  <PageIcon page={t} size={14} />
                </span>
                <span className="menu-label">{displayTitle(t)}</span>
                {def === t.id && <span className="menu-desc">Default</span>}
              </button>
              <button
                className="icon-btn sm"
                title={def === t.id ? "Stop using it for every new row" : "Use it for every new row"}
                aria-label="Default template"
                onClick={() => setDefault(def === t.id ? undefined : t.id)}
              >
                <Star size={13} fill={def === t.id ? "currentColor" : "none"} />
              </button>
              <button
                className="icon-btn sm"
                title="Edit template"
                aria-label="Edit template"
                onClick={() => {
                  pop.close();
                  window.location.hash = `/p/${t.id}`;
                }}
              >
                <Pencil size={13} />
              </button>
            </div>
          ))}
          {!templates.length && (
            <p className="muted small menu-note">A template is a ready-made page: new rows can start with its properties and content.</p>
          )}
          <div className="menu-sep" />
          <button
            className="menu-item"
            onClick={() => {
              pop.close();
              make(null);
            }}
          >
            <span className="menu-icon">
              <FileText size={14} />
            </span>
            <span className="menu-label">Blank page</span>
          </button>
          <button
            className="menu-item"
            onClick={() => {
              pop.close();
              newTemplate();
            }}
          >
            <span className="menu-icon">
              <Plus size={14} />
            </span>
            <span className="menu-label">New template</span>
          </button>
        </Popover>
      )}
    </span>
  );
}

/** Choose which databases a combined view shows, and where its "New" button adds rows. */
function SourcePicker({ dbApi }: { dbApi: DatabaseApi }) {
  const pages = useStore((s) => s.pages);
  const { db, setSchema, schema } = dbApi;
  const chosen = schema.sources ?? [];
  const candidates = Object.values(pages)
    .filter((p) => p.kind === "database" && !p.trashedAt && p.id !== db?.id && !p.schema?.sources)
    .sort((a, b) => displayTitle(a).localeCompare(displayTitle(b)));
  const set = (sources: string[], defaultSource = schema.defaultSource) =>
    setSchema({ ...schema, sources, defaultSource: sources.includes(defaultSource ?? "") ? defaultSource : sources[0] });

  return (
    <div className="source-picker">
      {candidates.length === 0 && <div className="menu-empty">Make a database first, then combine it here.</div>}
      {candidates.map((p) => (
        <label key={p.id} className="row-toggle pad">
          <input
            type="checkbox"
            checked={chosen.includes(p.id)}
            onChange={(e) => set(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))}
          />
          <PageIcon page={p} size={14} /> {displayTitle(p)}
        </label>
      ))}
      {chosen.length > 1 && (
        <>
          <div className="menu-sep" />
          <label className="source-default">
            <span className="muted small">"New" adds rows to</span>
            <select
              className="select sm"
              value={schema.defaultSource ?? chosen[0]}
              onChange={(e) => set(chosen, e.target.value)}
            >
              {chosen.map((id) => (
                <option key={id} value={id}>
                  {displayTitle(pages[id])}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}

/** Tick many properties and delete them in one go (or every hidden one). */
function PropertyCleanup({ dbApi, onDone }: { dbApi: DatabaseApi; onDone: () => void }) {
  const { schema, setSchema } = dbApi;
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const hiddenEverywhere = schema.properties.filter((p) => schema.views.every((v) => v.hiddenProperties.includes(p.id)));
  const shown = schema.properties.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (id: string) =>
    setChosen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <div className="cleanup">
      <input className="input" autoFocus placeholder="Find properties…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="cleanup-actions">
        <button className="link-btn" onClick={() => setChosen(new Set([...chosen, ...shown.map((p) => p.id)]))}>
          Select all{q ? " shown" : ""}
        </button>
        {hiddenEverywhere.length > 0 && (
          <button className="link-btn" onClick={() => setChosen(new Set(hiddenEverywhere.map((p) => p.id)))}>
            Select hidden ones ({hiddenEverywhere.length})
          </button>
        )}
        <button className="link-btn" onClick={() => setChosen(new Set())}>
          Clear
        </button>
      </div>
      <div className="cleanup-list">
        {shown.map((p) => (
          <label key={p.id} className="row-toggle pad">
            <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} />
            <PropIcon type={p.type} /> {p.name}
          </label>
        ))}
      </div>
      <div className="cleanup-foot">
        <button className="btn ghost sm" onClick={onDone}>
          Back
        </button>
        <button
          className="btn sm danger-solid"
          disabled={!chosen.size}
          onClick={() => {
            if (!confirm(`Delete ${chosen.size} ${chosen.size === 1 ? "property" : "properties"}? Their values will be lost.`)) return;
            let next = schema;
            for (const id of chosen) next = removeProperty(next, id);
            setSchema(next);
            onDone();
          }}
        >
          Delete {chosen.size || ""}
        </button>
      </div>
    </div>
  );
}

/** A labelled dropdown of columns. */
function PropSelect({
  label,
  value,
  options,
  onChange,
  empty,
  extra,
}: {
  label: string;
  value?: string;
  options: Property[];
  onChange: (id: string) => void;
  empty?: string;
  extra?: [string, string];
}) {
  return (
    <label className="opt-row">
      <span>{label}</span>
      <select className="select sm" value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        {extra && <option value={extra[0]}>{extra[1]}</option>}
      </select>
    </label>
  );
}

function ChartOptions({ view, schema, setView }: { view: View; schema: DatabaseSchema; setView: (p: Partial<View>) => void }) {
  const c = view.chart ?? defaultChart(schema);
  const set = (patch: Partial<NonNullable<View["chart"]>>) => setView({ chart: { ...c, ...patch } });
  const groupable = schema.properties.filter((p) => p.type !== "relation" && p.type !== "timer" && p.type !== "text" && p.type !== "url");
  const numbers = schema.properties.filter((p) => effectiveType(p) === "number" || p.type === "timer");
  const groupProp = schema.properties.find((p) => p.id === c.groupBy);
  const byDate = c.groupBy === "createdAt" || (groupProp && effectiveType(groupProp) === "date");
  return (
    <div className="view-opts">
      <div className="opt-row">
        <span>Chart</span>
        <div className="segmented small">
          {(["bar", "line", "donut", "number"] as const).map((k) => (
            <button key={k} className={c.kind === k ? "active" : ""} onClick={() => set({ kind: k })}>
              {k[0].toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <label className="opt-row">
        <span>Group by</span>
        <select className="select sm" value={c.groupBy} onChange={(e) => set({ groupBy: e.target.value })}>
          <option value="createdAt">Date created</option>
          {groupable.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {byDate && (
        <label className="opt-row">
          <span>Per</span>
          <select className="select sm" value={c.bucket ?? "month"} onChange={(e) => set({ bucket: e.target.value as "day" })}>
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
            <option value="year">Year</option>
          </select>
        </label>
      )}
      <label className="opt-row">
        <span>Show</span>
        <select
          className="select sm"
          value={c.measure === "count" ? "count" : `${c.measure}:${c.measureProperty}`}
          onChange={(e) => {
            const [m, p] = e.target.value.split(":");
            set({ measure: m as "count", measureProperty: p });
          }}
        >
          <option value="count">Number of rows</option>
          {numbers.flatMap((p) => [
            <option key={`s${p.id}`} value={`sum:${p.id}`}>
              Total {p.name}
            </option>,
            <option key={`a${p.id}`} value={`average:${p.id}`}>
              Average {p.name}
            </option>,
          ])}
        </select>
      </label>
    </div>
  );
}

/** Shared filter values: change one here and every view that filters by it follows. */
function SharedValuesEditor() {
  const [list, setList] = useState(sharedValues);
  const save = (next: typeof list) => {
    setList(next);
    setSharedValues(next);
  };
  return (
    <div className="shared-values">
      <div className="menu-sep" />
      <div className="menu-hint">Shared values (used by filters in any view)</div>
      {list.map((v, i) => (
        <div key={v.id} className="editor-row">
          <input className="input" value={v.name} placeholder="Name, e.g. Current project" onChange={(e) => save(list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <span className="muted">=</span>
          <input className="input" value={v.value} placeholder="Value, e.g. Finals" onChange={(e) => save(list.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
          <button className="icon-btn" aria-label="Delete shared value" onClick={() => save(list.filter((_, j) => j !== i))}>
            <X size={14} />
          </button>
        </div>
      ))}
      <MenuItem icon={<Plus size={14} />} onClick={() => save([...list, { id: newId(), name: "", value: "" }])}>
        Add a shared value
      </MenuItem>
    </div>
  );
}
