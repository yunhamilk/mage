// Everything you've saved, in two tabs:
//   - Pages: every page, database row and database, newest first, like Evernote's note list.
//   - Files: every picture, document and recording in your pages and Files & media columns.
// Both can be narrowed down with Filter (by kind), by typing, and put in a different order.
import { isTemplateRow } from "../lib/rowTemplates.ts";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FileText, Film, Image as ImageIcon, ListFilter, Mic, Paperclip, Search } from "lucide-react";
import { ancestors, displayTitle, isRow, useStore } from "../store.ts";
import { notebook } from "../engine/workspace.ts";
import { pageHref } from "../lib/router.ts";
import { PageIcon } from "../components/PageIcon.tsx";
import { MenuItem, Popover, usePopover } from "../components/Popover.tsx";
import { FileViewer, useFileUrl } from "../components/FilesValue.tsx";
import {
  FILE_KINDS,
  fileExt,
  filesInContent,
  filesInRow,
  isVideo,
  type FileKind,
  type FoundFile,
} from "../lib/files.ts";
import type { PageMeta } from "../lib/types.ts";

type Tab = "pages" | "files";
type PageKind = "pages" | "rows" | "databases";
type Order = "created" | "edited" | "oldest" | "az" | "type";

const PAGE_KINDS: { kind: PageKind; label: string; desc?: string }[] = [
  { kind: "pages", label: "Pages" },
  { kind: "rows", label: "Database rows" },
  { kind: "databases", label: "Databases" },
];

interface Prefs {
  tab: Tab;
  /** What Filter shows; empty = everything. */
  pageKinds: PageKind[];
  fileKinds: FileKind[];
  pageOrder: Order;
  fileOrder: Order;
}

const PREFS = "notebook.allPages";
const DEFAULTS: Prefs = { tab: "pages", pageKinds: [], fileKinds: [], pageOrder: "created", fileOrder: "created" };

function readPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Partial<Prefs> & { kind?: string; order?: Order };
    const out = { ...DEFAULTS };
    if (saved.tab === "files") out.tab = "files";
    const pageKinds: string[] = saved.pageKinds ?? (saved.kind && saved.kind !== "all" ? [saved.kind] : []); // before the Files tab
    out.pageKinds = pageKinds.filter((k): k is PageKind => PAGE_KINDS.some((o) => o.kind === k));
    out.fileKinds = (saved.fileKinds ?? []).filter((k) => FILE_KINDS.some((o) => o.kind === k));
    const pageOrder = saved.pageOrder ?? saved.order;
    if (pageOrder && pageOrder !== "type") out.pageOrder = pageOrder;
    if (saved.fileOrder) out.fileOrder = saved.fileOrder;
    return out;
  } catch {
    return { ...DEFAULTS };
  }
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(today) - start(d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Earlier this week";
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function orderWords(order: Order): string {
  if (order === "edited") return "most recently edited first";
  if (order === "az") return "A to Z";
  if (order === "oldest") return "oldest first";
  if (order === "type") return "by type";
  return "newest first";
}

/** Sorts newest/oldest/edited/A to Z, given how to get each item's page and name. */
function sortBy<T>(items: T[], order: Order, page: (t: T) => PageMeta, name: (t: T) => string) {
  const key = order === "edited" ? "updatedAt" : "createdAt";
  items.sort((a, b) =>
    order === "az"
      ? name(a).localeCompare(name(b))
      : order === "oldest"
        ? page(a).createdAt.localeCompare(page(b).createdAt)
        : page(b)[key].localeCompare(page(a)[key]),
  );
}

// The files found in each page body, kept until that body changes.
const found = new WeakMap<object, Omit<FoundFile, "pageId">[]>();

/** Every file in the notebook's pages (not the trash or templates), once per page. */
function allFiles(pages: Record<string, PageMeta>): FoundFile[] {
  const nb = notebook();
  const out: FoundFile[] = [];
  for (const p of Object.values(pages)) {
    if (p.trashedAt || isTemplateRow(p)) continue;
    const content = nb.getContent(p.id);
    let inBody = content ? found.get(content) : undefined;
    if (content && !inBody) {
      inBody = filesInContent(content);
      found.set(content, inBody);
    }
    const seen = new Set<string>();
    for (const f of [...(inBody ?? []), ...filesInRow(p, p.parentId ? pages[p.parentId]?.schema : null)]) {
      const key = `${f.url}|${f.column ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...f, pageId: p.id });
    }
  }
  return out;
}

export function AllPages() {
  const pages = useStore((s) => s.pages);
  const [prefs, setPrefs] = useState(readPrefs);
  const [q, setQ] = useState("");
  const set = (p: Partial<Prefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    try {
      localStorage.setItem(PREFS, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const pageList = useMemo(() => Object.values(pages).filter((p) => !p.trashedAt && !isTemplateRow(p)), [pages]);
  const files = useMemo(() => allFiles(pages), [pages]);
  const tab = prefs.tab;

  return (
    <div className="all-pages">
      <h1>All pages</h1>
      <div className="view-tabs all-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === "pages"}
          className={`view-tab ${tab === "pages" ? "active" : ""}`}
          onClick={() => set({ tab: "pages" })}
        >
          <FileText size={15} /> Pages <span className="all-tab-count">{pageList.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "files"}
          className={`view-tab ${tab === "files" ? "active" : ""}`}
          onClick={() => set({ tab: "files" })}
        >
          <Paperclip size={15} /> Files <span className="all-tab-count">{files.length}</span>
        </button>
      </div>
      {tab === "pages" ? (
        <PagesTab pages={pages} list={pageList} q={q} setQ={setQ} prefs={prefs} set={set} />
      ) : (
        <FilesTab pages={pages} files={files} q={q} setQ={setQ} prefs={prefs} set={set} />
      )}
    </div>
  );
}

interface TabProps {
  pages: Record<string, PageMeta>;
  q: string;
  setQ: (q: string) => void;
  prefs: Prefs;
  set: (p: Partial<Prefs>) => void;
}

function Tools({
  q,
  setQ,
  filter,
  order,
  onOrder,
  orders,
}: {
  q: string;
  setQ: (q: string) => void;
  filter: ReactNode;
  order: Order;
  onOrder: (o: Order) => void;
  orders: [Order, string][];
}) {
  return (
    <div className="all-tools">
      <div className="all-search">
        <Search size={15} />
        <input placeholder="Search by any word…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {filter}
      <select className="select sm all-order" value={order} onChange={(e) => onOrder(e.target.value as Order)} aria-label="Order">
        {orders.map(([o, label]) => (
          <option key={o} value={o}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}

const DATE_ORDERS: [Order, string][] = [
  ["created", "Newest first"],
  ["edited", "Recently edited"],
  ["oldest", "Oldest first"],
  ["az", "A to Z"],
];

/** "Filter" with a tick box for each kind of thing; nothing ticked shows everything. */
function KindFilter<K extends string>({
  options,
  chosen,
  counts,
  onChange,
}: {
  options: { kind: K; label: string; desc?: string }[];
  chosen: K[];
  counts: Record<string, number>;
  onChange: (kinds: K[]) => void;
}) {
  const pop = usePopover();
  const names = options.filter((o) => chosen.includes(o.kind)).map((o) => o.label);
  return (
    <>
      <button className={`btn all-filter ${names.length ? "on" : ""}`} onClick={(e) => pop.toggle(e.currentTarget)}>
        <ListFilter size={15} /> {names.length ? names.join(", ") : "Filter"}
      </button>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={250}>
          <div className="menu-hint">Show only</div>
          {options.map((o) => (
            <label key={o.kind} className="menu-item filter-check">
              <input
                type="checkbox"
                className="checkbox"
                checked={chosen.includes(o.kind)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? options.map((x) => x.kind).filter((k) => k === o.kind || chosen.includes(k))
                      : chosen.filter((k) => k !== o.kind),
                  )
                }
              />
              <span className="menu-label">
                {o.label}
                {o.desc && <span className="menu-desc">{o.desc}</span>}
              </span>
              <span className="menu-right">{counts[o.kind] ?? 0}</span>
            </label>
          ))}
          {chosen.length > 0 && (
            <>
              <div className="menu-sep" />
              <MenuItem onClick={() => onChange([])}>Show everything</MenuItem>
            </>
          )}
        </Popover>
      )}
    </>
  );
}

// ---------- Pages ----------

function PagesTab({ pages, list: all, q, setQ, prefs, set }: TabProps & { list: PageMeta[] }) {
  const order = prefs.pageOrder;
  const { counts, list } = useMemo(() => {
    const kindOf = (p: PageMeta): PageKind => (p.kind === "database" ? "databases" : isRow(p, pages) ? "rows" : "pages");
    const counts: Record<string, number> = {};
    for (const p of all) counts[kindOf(p)] = (counts[kindOf(p)] ?? 0) + 1;
    const matches = q.trim() ? new Set(notebook().search(q, 10_000).map((h) => h.id)) : null;
    const kinds = prefs.pageKinds;
    const list = all.filter((p) => (!kinds.length || kinds.includes(kindOf(p))) && (!matches || matches.has(p.id)));
    sortBy(list, order, (p) => p, displayTitle);
    return { counts, list };
  }, [all, pages, prefs.pageKinds, order, q]);

  const dateOf = (p: PageMeta) => (order === "edited" ? p.updatedAt : p.createdAt);
  let lastGroup = "";

  return (
    <>
      <p className="muted all-sub">Everything you've saved, {orderWords(order)}.</p>
      <Tools
        q={q}
        setQ={setQ}
        order={order}
        onOrder={(o) => set({ pageOrder: o })}
        orders={DATE_ORDERS}
        filter={<KindFilter options={PAGE_KINDS} chosen={prefs.pageKinds} counts={counts} onChange={(k) => set({ pageKinds: k })} />}
      />
      <div className="all-count muted small">
        {list.length} {list.length === 1 ? "page" : "pages"}
      </div>
      <ul className="all-list">
        {list.map((p) => {
          const group = order === "az" ? "" : dayLabel(dateOf(p));
          const header = group && group !== lastGroup ? group : null;
          lastGroup = group;
          const path = ancestors(pages, p.id).map(displayTitle).join(" / ");
          const text = p.kind === "database" ? "" : notebook().textOf(p.id).slice(0, 180);
          return (
            <li key={p.id}>
              {header && <div className="all-group">{header}</div>}
              <a className="all-item" href={pageHref(p.id)}>
                <span className="all-icon">
                  <PageIcon page={p} />
                </span>
                <span className="all-main">
                  <span className="all-title">{displayTitle(p)}</span>
                  {path && <span className="all-path">{path}</span>}
                  {text && <span className="all-text">{text}</span>}
                </span>
                <span className="all-date">{shortDate(dateOf(p))}</span>
              </a>
            </li>
          );
        })}
      </ul>
      {!list.length && <p className="empty-note">Nothing matches.</p>}
    </>
  );
}

// ---------- Files ----------

const KIND_ORDER: Record<FileKind, number> = { image: 0, document: 1, recording: 2 };
const KIND_LABEL: Record<FileKind, string> = { image: "Images", document: "Documents", recording: "Recordings" };

function FilesTab({ pages, files, q, setQ, prefs, set }: TabProps & { files: FoundFile[] }) {
  const [viewing, setViewing] = useState<FoundFile | null>(null);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of files) c[f.kind] = (c[f.kind] ?? 0) + 1;
    return c;
  }, [files]);

  const order = prefs.fileOrder;
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const kinds = prefs.fileKinds;
    const items = files.filter((f) => {
      if (kinds.length && !kinds.includes(f.kind)) return false;
      if (!words.length) return true;
      const page = pages[f.pageId];
      const hay = `${f.name} ${f.column ?? ""} ${fileExt(f)} ${page ? displayTitle(page) : ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (order === "type") items.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));
    else sortBy(items, order, (f) => pages[f.pageId], (f) => f.name);
    return items;
  }, [files, pages, prefs.fileKinds, order, q]);

  const dateOf = (f: FoundFile) => (order === "edited" ? pages[f.pageId].updatedAt : pages[f.pageId].createdAt);
  let lastGroup = "";

  return (
    <>
      <p className="muted all-sub">Every picture, document and recording in your pages, {orderWords(order)}.</p>
      <Tools
        q={q}
        setQ={setQ}
        order={order}
        onOrder={(o) => set({ fileOrder: o })}
        orders={[...DATE_ORDERS, ["type", "By type"]]}
        filter={<KindFilter options={FILE_KINDS} chosen={prefs.fileKinds} counts={counts} onChange={(k) => set({ fileKinds: k })} />}
      />
      <div className="all-count muted small">
        {list.length} {list.length === 1 ? "file" : "files"}
      </div>
      <ul className="all-list">
        {list.map((f) => {
          const group = order === "az" ? "" : order === "type" ? KIND_LABEL[f.kind] : dayLabel(dateOf(f));
          const header = group && group !== lastGroup ? group : null;
          lastGroup = group;
          return (
            <li key={`${f.pageId}|${f.url}|${f.column ?? ""}`}>
              {header && <div className="all-group">{header}</div>}
              <FileRow file={f} pages={pages} date={shortDate(dateOf(f))} onOpen={() => setViewing(f)} />
            </li>
          );
        })}
      </ul>
      {!list.length &&
        (files.length ? (
          <p className="empty-note">Nothing matches.</p>
        ) : (
          <p className="empty-note">
            No files yet. Pictures, documents and recordings show up here once you add them to a page (type / and choose
            Image, File, Audio or Video) or to a Files &amp; media column.
          </p>
        ))}
      {viewing && <FileViewer file={viewing} kind={viewing.kind} onClose={() => setViewing(null)} />}
    </>
  );
}

/** True once the element has scrolled near the screen (so long lists don't load every picture at once). */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), {
      rootMargin: "300px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

function FileRow({
  file,
  pages,
  date,
  onOpen,
}: {
  file: FoundFile;
  pages: Record<string, PageMeta>;
  date: string;
  onOpen: () => void;
}) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const src = useFileUrl(seen && file.kind === "image" ? file.url : "");
  const page = pages[file.pageId];
  const parent = page.parentId ? pages[page.parentId] : undefined;
  // Rows of a "rows without pages" database have no page of their own: go to the database.
  const linkTo = parent?.schema?.simpleRows ? parent.id : page.id;
  const where = [...ancestors(pages, page.id), page].map(displayTitle).join(" / ");
  const ext = fileExt(file);
  const icon =
    file.kind === "image" ? (
      <ImageIcon size={18} />
    ) : file.kind === "recording" ? (
      isVideo(file.name) || isVideo(file.url) ? (
        <Film size={18} />
      ) : (
        <Mic size={18} />
      )
    ) : (
      <FileText size={18} />
    );
  return (
    <div
      ref={ref}
      className="all-item file-item"
      role="button"
      tabIndex={0}
      title={`Open ${file.name}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <span className={`file-tile ${file.kind}`}>{src ? <img src={src} alt="" /> : icon}</span>
      <span className="all-main">
        <span className="all-title">{file.name}</span>
        <span className="all-path">
          {ext && <span className="file-ext">{ext}</span>}
          In{" "}
          <a href={pageHref(linkTo)} onClick={(e) => e.stopPropagation()}>
            {where}
          </a>
          {file.column && ` · ${file.column}`}
        </span>
      </span>
      <span className="all-date">{date}</span>
    </div>
  );
}
