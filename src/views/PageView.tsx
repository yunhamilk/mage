import { useEffect, useRef, useState } from "react";
import { isTemplateRow } from "../lib/rowTemplates.ts";
import type { PageMeta } from "../lib/types.ts";
import { Copy, Ellipsis, FileDown, FileText, History, LayoutTemplate, Lock, LockOpen, MoveHorizontal, Network, Plus, Smile, Trash2 } from "lucide-react";
import { ancestors, displayTitle, isRow, sidebarChildren, useStore } from "../store.ts";
import { PageIcon } from "../components/PageIcon.tsx";
import { isDone } from "../lib/query.ts";
import { repeatKey } from "../lib/recurrence.ts";
import { remindKey } from "../lib/automations.ts";
import { effectiveType } from "../lib/formula.ts";
import { AddToCalendar } from "../components/AddToCalendar.tsx";
import { buttonProps, timerProps } from "../components/RelationValue.tsx";
import { newProperty } from "../lib/schemaOps.ts";
import { navigate, pageHref } from "../lib/router.ts";
import { IconPicker } from "../components/IconPicker.tsx";
import { MenuItem, Popover, usePopover } from "../components/Popover.tsx";
import { PropValue } from "../components/PropValue.tsx";
import { PropIcon } from "../components/PropIcon.tsx";
import { PropertyMenu } from "../components/PropertyMenu.tsx";
import { useDatabase } from "../components/useDatabase.ts";
import { Editor } from "../components/Editor.tsx";
import { DatabaseView } from "./DatabaseView.tsx";
import { HistoryDialog } from "../components/HistoryDialog.tsx";
import { duplicate } from "../components/duplicate.ts";
import { pageMarkdown, printToPdf } from "../components/exportAll.ts";
import { download, fileName } from "../lib/exporters.ts";
import { notebook } from "../engine/workspace.ts";

/** Shown on a database template while you edit it. */
function TemplateBanner({ page, db }: { page: PageMeta; db: PageMeta }) {
  const isDefault = db.schema?.defaultTemplate === page.id;
  const setDefault = (on: boolean) => {
    const s = useStore.getState().pages[db.id]?.schema;
    if (s) useStore.getState().update(db.id, { schema: { ...s, defaultTemplate: on ? page.id : undefined } });
  };
  return (
    <div className="template-banner">
      <LayoutTemplate size={16} />
      <span className="grow">
        You're editing a template for <a href={pageHref(db.id)}>{displayTitle(db)}</a>. New rows made from it start with its
        properties, icon and content. Put <code>{"{today}"}</code> in its name for today's date.
      </span>
      <label className="check-label">
        <input type="checkbox" checked={isDefault} onChange={(e) => setDefault(e.target.checked)} /> Use for every new row
      </label>
      <a className="btn sm" href={pageHref(db.id)}>
        Done
      </a>
    </div>
  );
}

export function PageView({ id }: { id: string }) {
  const pages = useStore((s) => s.pages);
  const page = pages[id];
  const update = useStore((s) => s.update);
  const iconPop = usePopover();
  const menuPop = usePopover();
  const [showHistory, setShowHistory] = useState(false);
  // Restoring a version: close the editor first (so it saves what you typed), then put the
  // old version back, then open the editor again.
  const [restoring, setRestoring] = useState<unknown[] | null>(null);
  useEffect(() => {
    if (!restoring) return;
    void notebook()
      .restoreVersion(id, restoring)
      .then(() => setRestoring(null));
  }, [restoring, id]);

  if (!page) return <div className="page-missing">This page doesn't exist (or was deleted forever).</div>;

  const crumbs = ancestors(pages, id);
  const row = isRow(page, pages);
  const shownInline = new Set(notebook().linksFrom(id));
  // Databases already shown in the page don't need listing again at the bottom.
  const children = page.kind === "page" ? sidebarChildren(pages, id).filter((c) => !(c.kind === "database" && shownInline.has(c.id))) : [];
  const locked = page.locked === true;
  // Pages use the whole window unless you turn that off (Settings, or per page).
  const fullByDefault = notebook().getSetting<boolean>("layout.fullWidth") !== false;
  const wide = page.kind === "database" || (page.fullWidth ?? fullByDefault);
  const linkedFrom = notebook()
    .backlinks(id)
    .map((x) => pages[x])
    .filter(Boolean);

  return (
    <div className="page-view">
      <header className="topbar">
        <nav className="crumbs">
          {crumbs.map((c) => (
            <span key={c.id} className="crumb-wrap">
              <a className="crumb" href={pageHref(c.id)}>
                <span><PageIcon page={c} /></span> {displayTitle(c)}
              </a>
              <span className="crumb-sep">/</span>
            </span>
          ))}
          <span className="crumb current">
            <span><PageIcon page={page} /></span> {displayTitle(page)}
          </span>
        </nav>
        {locked && (
          <button className="lock-badge" onClick={() => update(id, { locked: false })} title="Click to unlock">
            <Lock size={13} /> Locked
          </button>
        )}
        <span className="topbar-meta">
          Edited {new Date(page.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        </span>
        <button className="icon-btn" onClick={(e) => menuPop.toggle(e.currentTarget)} aria-label="Page options">
          <Ellipsis size={18} />
        </button>
        {menuPop.anchor && (
          <Popover anchor={menuPop.anchor} onClose={menuPop.close} align="end" width={240}>
            <MenuItem
              icon={locked ? <LockOpen size={14} /> : <Lock size={14} />}
              onClick={() => {
                update(id, { locked: !locked });
                menuPop.close();
              }}
            >
              {locked ? "Unlock page" : page.kind === "database" ? "Lock columns and views" : "Lock page"}
            </MenuItem>
            {page.kind === "page" && (
              <MenuItem
                icon={<MoveHorizontal size={14} />}
                right={<span className={`mini-switch ${wide ? "on" : ""}`} />}
                onClick={() => update(id, { fullWidth: !wide })}
              >
                Full width
              </MenuItem>
            )}
            {page.kind === "page" && (
              <MenuItem
                icon={<History size={14} />}
                onClick={() => {
                  setShowHistory(true);
                  menuPop.close();
                }}
              >
                Version history
              </MenuItem>
            )}
            <MenuItem
              icon={<Copy size={14} />}
              onClick={() => {
                menuPop.close();
                duplicate(id, true);
              }}
            >
              Duplicate
            </MenuItem>
            {page.kind === "database" && page.schema && !page.schema.sources && (
              <MenuItem
                icon={<FileText size={14} />}
                right={<span className={`mini-switch ${page.schema.simpleRows ? "" : "on"}`} />}
                onClick={() => update(id, { schema: { ...page.schema!, simpleRows: !page.schema!.simpleRows } })}
              >
                Rows open as pages
              </MenuItem>
            )}
            <MenuItem icon={<Network size={14} />} onClick={() => navigate(`#/graph?focus=${id}`)}>
              Show in graph
            </MenuItem>
            <MenuItem
              icon={<FileDown size={14} />}
              onClick={() => {
                menuPop.close();
                setTimeout(printToPdf, 50);
              }}
            >
              Export as PDF
            </MenuItem>
            {page.kind === "page" && (
              <MenuItem
                icon={<FileDown size={14} />}
                onClick={() => {
                  download(`${fileName(page.title)}.md`, pageMarkdown(id), "text/markdown");
                  menuPop.close();
                }}
              >
                Export as Markdown
              </MenuItem>
            )}
            <div className="menu-sep" />
            <MenuItem
              danger
              icon={<Trash2 size={14} />}
              onClick={async () => {
                menuPop.close();
                await useStore.getState().trash(id);
                navigate(crumbs.length ? pageHref(crumbs[crumbs.length - 1].id) : "#/");
              }}
            >
              Move to trash
            </MenuItem>
          </Popover>
        )}
      </header>

      <div className={`page-body ${wide ? "wide" : ""}`}>
        {isTemplateRow(page) && page.parentId && pages[page.parentId] && <TemplateBanner page={page} db={pages[page.parentId]} />}
        <div className="page-head">
          {page.icon ? (
            <button className="page-icon" disabled={locked} onClick={(e) => iconPop.open(e.currentTarget)}>
              {page.icon}
            </button>
          ) : (
            !locked && (
              <button className="add-icon" onClick={(e) => iconPop.open(e.currentTarget)}>
                <Smile size={14} /> Add icon
              </button>
            )
          )}
          <IconPicker
            anchor={iconPop.anchor}
            onClose={iconPop.close}
            onPick={(icon) => update(id, { icon })}
          />
          <TitleInput
            key={id}
            value={page.title}
            onChange={(title) => update(id, { title })}
            placeholder={page.kind === "database" ? "Untitled database" : isTemplateRow(page) ? "Template name" : "Untitled"}
            readOnly={locked}
          />
        </div>

        {row && page.parentId && <RowProperties rowId={id} dbId={page.parentId} readOnly={locked} />}

        {page.kind === "database" ? (
          <DatabaseView key={id} dbId={id} />
        ) : (
          <>
            {!restoring && <Editor pageId={id} readOnly={locked} />}
            {children.length > 0 && (
              <div className="subpages">
                {children.map((c) => (
                  <a key={c.id} className="subpage" href={pageHref(c.id)}>
                    <span className="subpage-icon">{c.icon ?? <FileText size={16} />}</span>
                    {displayTitle(c)}
                  </a>
                ))}
              </div>
            )}
          </>
        )}

        {linkedFrom.length > 0 && (
          <div className="backlinks">
            <div className="backlinks-head">Linked from</div>
            {linkedFrom.map((p) => (
              <a key={p.id} className="subpage" href={pageHref(p.id)}>
                <span className="subpage-icon">{p.icon ?? <FileText size={16} />}</span>
                {displayTitle(p)}
              </a>
            ))}
          </div>
        )}
      </div>
      {showHistory && (
        <HistoryDialog pageId={id} onClose={() => setShowHistory(false)} onRestore={setRestoring} />
      )}
    </div>
  );
}

function TitleInput({
  value,
  onChange,
  placeholder,
  readOnly,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  readOnly?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (document.activeElement !== ref.current) setDraft(value);
  }, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = el.scrollHeight + "px";
  }, [draft]);
  useEffect(() => {
    // New, empty pages start with the cursor in the title.
    if (!value) ref.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <textarea
      ref={ref}
      className="page-title"
      rows={1}
      readOnly={readOnly}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => {
        const v = e.target.value.replace(/\n/g, "");
        setDraft(v);
        onChange(v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          // Jump into the page body.
          (document.querySelector(".bn-editor") as HTMLElement | null)?.focus();
        }
      }}
    />
  );
}

function RowProperties({ rowId, dbId, readOnly }: { rowId: string; dbId: string; readOnly?: boolean }) {
  const dbApi = useDatabase(dbId);
  const { schema, setSchema, setValue, addOption } = dbApi;
  const raw = useStore((s) => s.pages[rowId]);
  // The database's copy has formula results filled in.
  const row = dbApi.rows.find((r) => r.id === rowId) ?? raw;
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  if (!row) return null;
  const menuProp = menu && schema.properties.find((p) => p.id === menu.id);
  return (
    <div className={`row-props ${readOnly ? "readonly" : ""}`}>
      {schema.properties.map((p) => (
        <div className="row-prop" key={p.id}>
          <button className="row-prop-label" onClick={(e) => setMenu({ id: p.id, anchor: e.currentTarget })}>
            <PropIcon type={p.type} /> {p.name}
          </button>
          <div className="row-prop-value">
            <PropValue
              prop={p}
              value={row.props[p.id] ?? null}
              onChange={(v) => setValue(rowId, p.id, v)}
              onAddOption={(name) => addOption(p.id, name)}
              variant="panel"
              warnOverdue={!isDone(row, schema)}
              {...(p.type === "timer" ? timerProps(rowId, p) : {})}
              {...(p.type === "button" ? buttonProps(rowId, p) : {})}
              {...(p.type === "date"
                ? {
                    repeat: row.props[repeatKey(p.id)],
                    onRepeat: (v: string | null) => setValue(rowId, repeatKey(p.id), v),
                    remind: row.props[remindKey(p.id)],
                    onRemind: (m: number | null) => setValue(rowId, remindKey(p.id), m),
                  }
                : {})}
            />
            {effectiveType(p) === "date" && typeof row.props[p.id] === "string" && row.props[p.id] && (
              <AddToCalendar
                title={row.title}
                value={row.props[p.id] as string}
                remind={typeof row.props[remindKey(p.id)] === "number" ? (row.props[remindKey(p.id)] as number) : null}
              />
            )}
          </div>
        </div>
      ))}
      {!readOnly && <button
        className="add-prop"
        onClick={(e) => {
          const prop = newProperty(schema);
          setSchema({ ...schema, properties: [...schema.properties, prop] });
          setMenu({ id: prop.id, anchor: e.currentTarget });
        }}
      >
        <Plus size={14} /> Add a property
      </button>}
      {menu && menuProp && (
        <PropertyMenu anchor={menu.anchor} prop={menuProp} dbApi={dbApi} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}
