import { useEffect, useRef, useState } from "react";
import { Ellipsis, FileText, Plus, Smile, Trash2 } from "lucide-react";
import { ancestors, displayTitle, isRow, sidebarChildren, useStore } from "../store.ts";
import { PageIcon } from "../components/PageIcon.tsx";
import { isDone } from "../lib/query.ts";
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

export function PageView({ id }: { id: string }) {
  const pages = useStore((s) => s.pages);
  const page = pages[id];
  const update = useStore((s) => s.update);
  const iconPop = usePopover();
  const menuPop = usePopover();

  if (!page) return <div className="page-missing">This page doesn't exist (or was deleted forever).</div>;

  const crumbs = ancestors(pages, id);
  const row = isRow(page, pages);
  const children = page.kind === "page" ? sidebarChildren(pages, id) : [];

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
        <span className="topbar-meta">
          Edited {new Date(page.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        </span>
        <button className="icon-btn" onClick={(e) => menuPop.toggle(e.currentTarget)} aria-label="Page options">
          <Ellipsis size={18} />
        </button>
        {menuPop.anchor && (
          <Popover anchor={menuPop.anchor} onClose={menuPop.close} align="end" width={220}>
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

      <div className={`page-body ${page.kind === "database" ? "wide" : ""}`}>
        <div className="page-head">
          {page.icon ? (
            <button className="page-icon" onClick={(e) => iconPop.open(e.currentTarget)}>
              {page.icon}
            </button>
          ) : (
            <button className="add-icon" onClick={(e) => iconPop.open(e.currentTarget)}>
              <Smile size={14} /> Add icon
            </button>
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
            placeholder={page.kind === "database" ? "Untitled database" : "Untitled"}
          />
        </div>

        {row && page.parentId && <RowProperties rowId={id} dbId={page.parentId} />}

        {page.kind === "database" ? (
          <DatabaseView key={id} dbId={id} />
        ) : (
          <>
            <Editor pageId={id} />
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
      </div>
    </div>
  );
}

function TitleInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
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

function RowProperties({ rowId, dbId }: { rowId: string; dbId: string }) {
  const dbApi = useDatabase(dbId);
  const { schema, setSchema, setValue, addOption } = dbApi;
  const row = useStore((s) => s.pages[rowId]);
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  if (!row) return null;
  const menuProp = menu && schema.properties.find((p) => p.id === menu.id);
  return (
    <div className="row-props">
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
            />
          </div>
        </div>
      ))}
      <button
        className="add-prop"
        onClick={(e) => {
          const prop = newProperty(schema);
          setSchema({ ...schema, properties: [...schema.properties, prop] });
          setMenu({ id: prop.id, anchor: e.currentTarget });
        }}
      >
        <Plus size={14} /> Add a property
      </button>
      {menu && menuProp && (
        <PropertyMenu anchor={menu.anchor} prop={menuProp} dbApi={dbApi} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}
