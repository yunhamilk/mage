import { useState } from "react";
import {
  ChevronRight,
  Ellipsis,
  Download,
  FilePlus,
  FileText,
  House,
  RefreshCw,
  Library,
  Network,
  Plus,
  Search,
  Settings,
  Table2,
  Trash2,
} from "lucide-react";
import { displayTitle, sidebarChildren, useStore } from "../store.ts";
import { PageIcon } from "./PageIcon.tsx";
import { navigate, pageHref, type Route } from "../lib/router.ts";
import { TEMPLATES } from "../lib/templates.ts";
import type { PageMeta } from "../lib/types.ts";
import { MenuItem, Popover, usePopover } from "./Popover.tsx";
import { ImportDialog } from "./ImportDialog.tsx";
import { useSync } from "./syncRunner.ts";
import { useBlockDropZone } from "./blockDrag.ts";

// Which pages are expanded in the sidebar (remembered in this browser).
const OPEN_KEY = "notebook.sidebar.open";
function readOpen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}

/** Makes a page or a database (from a template) and opens it. */
export function createAndOpen(parentId: string | null, templateId?: string) {
  const store = useStore.getState();
  if (!templateId) {
    const p = store.create({ parentId });
    navigate(pageHref(p.id));
    return p;
  }
  const t = TEMPLATES.find((x) => x.id === templateId)!;
  const { page, rows } = t.build();
  const created = store.create({ ...page, parentId });
  for (const r of rows) store.create(r);
  navigate(pageHref(created.id));
  return created;
}

export function NewMenu({
  anchor,
  onClose,
  parentId,
  onImport,
}: {
  anchor: HTMLElement;
  onClose: () => void;
  parentId: string | null;
  onImport?: () => void;
}) {
  return (
    <Popover anchor={anchor} onClose={onClose} width={280}>
      <MenuItem
        icon={<FileText size={14} />}
        onClick={() => {
          createAndOpen(parentId);
          onClose();
        }}
      >
        Blank page
      </MenuItem>
      <div className="menu-hint">Databases</div>
      {TEMPLATES.map((t) => (
        <button
          key={t.id}
          className="menu-item tall"
          onClick={() => {
            createAndOpen(parentId, t.id);
            onClose();
          }}
        >
          <span className="menu-icon emoji">{t.icon}</span>
          <span className="menu-label">
            {t.name}
            <span className="menu-desc">{t.description}</span>
          </span>
        </button>
      ))}
      {onImport && (
        <>
          <div className="menu-sep" />
          <MenuItem
            icon={<Download size={14} />}
            onClick={() => {
              onClose();
              onImport();
            }}
          >
            Import from Notion
          </MenuItem>
        </>
      )}
    </Popover>
  );
}

export function Sidebar({ route, onSearch }: { route: Route; onSearch: () => void }) {
  const pages = useStore((s) => s.pages);
  // A block dragged from a page (⠿) can be dropped on a page here (it moves into it) or on a
  // database (it becomes a new row). Held there a moment, the page opens, so the block can be
  // dropped anywhere in it. See blockDrag.ts.
  const dropZone = useBlockDropZone((under, d) => {
    const item = under.closest<HTMLElement>(".tree-item[data-page-id]");
    const p = item ? useStore.getState().pages[item.dataset.pageId!] : undefined;
    if (!item || !p) return null;
    const onHold =
      p.id === activeId
        ? undefined
        : () => {
            navigate(pageHref(p.id));
            // Its pages inside show too, to go on to one of them.
            if (sidebarChildren(useStore.getState().pages, p.id).length) expand(p.id);
          };
    // The page the block is in, or a combined database: nothing to drop on, but it can be opened.
    if (p.id === d.pageId || (p.kind === "database" && p.schema?.sources)) return onHold ? { el: item, onHold } : null;
    if (p.kind === "database") return { target: { kind: "new", dbId: p.id }, el: item, label: "New row", onHold };
    return { target: { kind: "page", pageId: p.id }, el: item, label: "Move here", onHold };
  });
  const [open, setOpen] = useState(readOpen);
  const newPop = usePopover();
  const [dropTop, setDropTop] = useState(false);
  const [importing, setImporting] = useState(false);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify([...n]));
      } catch {
        /* ignore */
      }
      return n;
    });
  const expand = (id: string) => {
    if (!open.has(id)) toggle(id);
  };
  const activeId = route.name === "page" ? route.id : null;
  const top = sidebarChildren(pages, null);

  return (
    <aside className="sidebar" ref={dropZone}>
      <div className="side-brand">
        <span className="brand-mark">M</span>
        Mage
      </div>
      <button className="side-link" onClick={onSearch}>
        <Search size={16} /> Search <kbd>⌘K</kbd>
      </button>
      <a className={`side-link ${route.name === "home" ? "active" : ""}`} href="#/">
        <House size={16} /> Home
      </a>
      <a className={`side-link ${route.name === "all" ? "active" : ""}`} href="#/all">
        <Library size={16} /> All pages
      </a>
      <a className={`side-link ${route.name === "graph" ? "active" : ""}`} href="#/graph">
        <Network size={16} /> Graph
      </a>

      <div
        className={`side-section ${dropTop ? "drop-target" : ""}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("text/page-id")) return;
          e.preventDefault();
          setDropTop(true);
        }}
        onDragLeave={() => setDropTop(false)}
        onDrop={(e) => {
          setDropTop(false);
          const id = e.dataTransfer.getData("text/page-id");
          if (id) movePage(id, null, "inside");
        }}
      >
        <span>Pages</span>
        <button
          className="icon-btn sm"
          onClick={(e) => newPop.toggle(e.currentTarget)}
          aria-label="New page"
          title="New page or database"
        >
          <Plus size={14} />
        </button>
      </div>
      <div className="side-tree">
        {top.map((p) => (
          <TreeItem
            key={p.id}
            page={p}
            depth={0}
            pages={pages}
            open={open}
            toggle={toggle}
            expand={expand}
            activeId={activeId}
          />
        ))}
        {!top.length && <div className="side-empty">No pages yet</div>}
        <button className="side-link subtle" onClick={() => createAndOpen(null)}>
          <Plus size={16} /> New page
        </button>
        <button className="side-link subtle" onClick={(e) => newPop.toggle(e.currentTarget)}>
          <Table2 size={16} /> New database…
        </button>
      </div>

      <div className="side-bottom">
        <SyncStatus />
        <a className={`side-link ${route.name === "trash" ? "active" : ""}`} href="#/trash">
          <Trash2 size={16} /> Trash
        </a>
        <a className={`side-link ${route.name === "settings" ? "active" : ""}`} href="#/settings">
          <Settings size={16} /> Settings
        </a>
      </div>
      {newPop.anchor && (
        <NewMenu
          anchor={newPop.anchor}
          onClose={newPop.close}
          parentId={null}
          onImport={() => setImporting(true)}
        />
      )}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </aside>
  );
}

/** Drag-and-drop: put `id` before/after/inside `targetId` (null target = top level). */
function movePage(id: string, targetId: string | null, where: "before" | "after" | "inside") {
  const { pages, update } = useStore.getState();
  if (id === targetId) return;
  // Don't allow dropping a page inside its own children.
  for (let cur = targetId; cur; cur = pages[cur]?.parentId ?? null) if (cur === id) return;
  if (where === "inside") {
    const kids = sidebarChildren(pages, targetId);
    update(id, { parentId: targetId, position: Math.max(0, ...kids.map((k) => k.position)) + 1 });
    return;
  }
  const target = pages[targetId!];
  const siblings = sidebarChildren(pages, target.parentId).filter((s) => s.id !== id);
  const i = siblings.findIndex((s) => s.id === target.id);
  const neighbor = where === "before" ? siblings[i - 1] : siblings[i + 1];
  const position = neighbor
    ? (target.position + neighbor.position) / 2
    : target.position + (where === "before" ? -1 : 1);
  update(id, { parentId: target.parentId, position });
}

function TreeItem({
  page,
  depth,
  pages,
  open,
  toggle,
  expand,
  activeId,
}: {
  page: PageMeta;
  depth: number;
  pages: Record<string, PageMeta>;
  open: Set<string>;
  toggle: (id: string) => void;
  expand: (id: string) => void;
  activeId: string | null;
}) {
  const kids = sidebarChildren(pages, page.id);
  const isOpen = open.has(page.id);
  const morePop = usePopover();
  const addPop = usePopover();
  const [drop, setDrop] = useState<"before" | "after" | "inside" | null>(null);
  const isDb = page.kind === "database";

  return (
    <>
      <div
        className={`tree-item ${activeId === page.id ? "active" : ""} ${drop ? `drop-${drop}` : ""}`}
        data-page-id={page.id}
        style={{ paddingLeft: 8 + depth * 14 }}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/page-id", page.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("text/page-id")) return;
          e.preventDefault();
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          const y = (e.clientY - r.top) / r.height;
          setDrop(y < 0.28 ? "before" : y > 0.72 || isDb ? (y < 0.5 ? "before" : "after") : "inside");
        }}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const id = e.dataTransfer.getData("text/page-id");
          if (id && drop) {
            movePage(id, page.id, drop);
            if (drop === "inside") expand(page.id);
          }
          setDrop(null);
        }}
        onClick={() => navigate(pageHref(page.id))}
      >
        <button
          className={`tree-toggle ${isOpen ? "open" : ""} ${isDb ? "hidden" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            toggle(page.id);
          }}
          aria-label={isOpen ? "Collapse" : "Expand"}
        >
          <ChevronRight size={14} />
        </button>
        <span className="tree-icon"><PageIcon page={page} /></span>
        <span className="tree-title">{displayTitle(page)}</span>
        <span className="tree-actions" onClick={(e) => e.stopPropagation()}>
          <button className="icon-btn sm" onClick={(e) => morePop.toggle(e.currentTarget)} aria-label="More">
            <Ellipsis size={14} />
          </button>
          {!isDb && (
            <button
              className="icon-btn sm"
              onClick={(e) => addPop.toggle(e.currentTarget)}
              aria-label="Add a page inside"
              title="Add a page inside"
            >
              <Plus size={14} />
            </button>
          )}
        </span>
      </div>
      {morePop.anchor && (
        <Popover anchor={morePop.anchor} onClose={morePop.close} width={220}>
          {!isDb && (
            <MenuItem
              icon={<FilePlus size={14} />}
              onClick={() => {
                expand(page.id);
                createAndOpen(page.id);
                morePop.close();
              }}
            >
              Add a page inside
            </MenuItem>
          )}
          {!isDb && (
            <MenuItem
              icon={<Table2 size={14} />}
              onClick={(() => {
                expand(page.id);
                createAndOpen(page.id, "todo");
                morePop.close();
              })}
            >
              Add a to-do list inside
            </MenuItem>
          )}
          <MenuItem
            danger
            icon={<Trash2 size={14} />}
            onClick={async () => {
              morePop.close();
              await useStore.getState().trash(page.id);
              if (activeId === page.id) navigate("#/");
            }}
          >
            Move to trash
          </MenuItem>
        </Popover>
      )}
      {addPop.anchor && (
        <NewMenu
          anchor={addPop.anchor}
          onClose={() => {
            addPop.close();
            expand(page.id);
          }}
          parentId={page.id}
        />
      )}
      {isOpen && !isDb && (
        <>
          {kids.map((k) => (
            <TreeItem
              key={k.id}
              page={k}
              depth={depth + 1}
              pages={pages}
              open={open}
              toggle={toggle}
              expand={expand}
              activeId={activeId}
            />
          ))}
          {!kids.length && (
            <div className="tree-empty" style={{ paddingLeft: 8 + (depth + 1) * 14 + 20 }}>
              No pages inside
            </div>
          )}
        </>
      )}
    </>
  );
}

/** "Synced 3 min ago" at the bottom of the sidebar, when sync is on. */
function SyncStatus() {
  const sync = useSync();
  if (!sync.mode) return null;
  const label =
    sync.status === "syncing"
      ? "Syncing…"
      : sync.status === "needs-sign-in"
        ? "Sync paused: reconnect"
        : sync.status === "needs-passphrase" || sync.status === "lock-removed"
          ? "Sync paused: see Settings"
          : sync.status === "error"
          ? "Sync problem"
          : sync.last
            ? `Synced ${new Date(sync.last).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
            : "Sync on";
  return (
    <a className={`side-link sync-status ${sync.status}`} href="#/settings" title={sync.message ?? undefined}>
      <RefreshCw size={14} className={sync.status === "syncing" ? "spin" : ""} /> {label}
    </a>
  );
}
