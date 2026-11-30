// Every page you've saved, newest first, like Evernote's note list. Narrow it down by type
// or by typing, and open anything to read, annotate or turn into tasks.
import { isTemplateRow } from "../lib/rowTemplates.ts";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { ancestors, displayTitle, isRow, useStore } from "../store.ts";
import { notebook } from "../engine/workspace.ts";
import { pageHref } from "../lib/router.ts";
import { PageIcon } from "../components/PageIcon.tsx";
import type { PageMeta } from "../lib/types.ts";

type Kind = "all" | "pages" | "rows" | "databases";
type Order = "created" | "edited" | "oldest" | "az";

const PREFS = "notebook.allPages";
function readPrefs(): { kind: Kind; order: Order } {
  try {
    return { kind: "all", order: "created", ...JSON.parse(localStorage.getItem(PREFS) ?? "{}") };
  } catch {
    return { kind: "all", order: "created" };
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

export function AllPages() {
  const pages = useStore((s) => s.pages);
  const [prefs, setPrefs] = useState(readPrefs);
  const [q, setQ] = useState("");
  const set = (p: Partial<typeof prefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    try {
      localStorage.setItem(PREFS, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const list = useMemo(() => {
    const nb = notebook();
    const matches = q.trim() ? new Set(nb.search(q, 10_000).map((h) => h.id)) : null;
    const kindOf = (p: PageMeta): Kind => (p.kind === "database" ? "databases" : isRow(p, pages) ? "rows" : "pages");
    const items = Object.values(pages).filter(
      (p) => !p.trashedAt && !isTemplateRow(p) && (prefs.kind === "all" || kindOf(p) === prefs.kind) && (!matches || matches.has(p.id)),
    );
    const key = prefs.order === "edited" ? "updatedAt" : "createdAt";
    items.sort((a, b) =>
      prefs.order === "az"
        ? displayTitle(a).localeCompare(displayTitle(b))
        : prefs.order === "oldest"
          ? a.createdAt.localeCompare(b.createdAt)
          : b[key].localeCompare(a[key]),
    );
    return items;
  }, [pages, prefs, q]);

  const dateOf = (p: PageMeta) => (prefs.order === "edited" ? p.updatedAt : p.createdAt);
  let lastGroup = "";

  return (
    <div className="all-pages">
      <h1>All pages</h1>
      <p className="muted">
        Everything you've saved, {prefs.order === "edited" ? "most recently edited" : prefs.order === "az" ? "A to Z" : prefs.order === "oldest" ? "oldest" : "newest"} first.
      </p>
      <div className="all-tools">
        <div className="all-search">
          <Search size={15} />
          <input placeholder="Filter by any word…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="segmented">
          {(
            [
              ["all", "Everything"],
              ["pages", "Pages"],
              ["rows", "Database rows"],
              ["databases", "Databases"],
            ] as [Kind, string][]
          ).map(([k, label]) => (
            <button key={k} className={prefs.kind === k ? "active" : ""} onClick={() => set({ kind: k })}>
              {label}
            </button>
          ))}
        </div>
        <select className="select sm" value={prefs.order} onChange={(e) => set({ order: e.target.value as Order })}>
          <option value="created">Newest first</option>
          <option value="edited">Recently edited</option>
          <option value="oldest">Oldest first</option>
          <option value="az">A to Z</option>
        </select>
      </div>
      <div className="all-count muted small">
        {list.length} {list.length === 1 ? "page" : "pages"}
      </div>
      <ul className="all-list">
        {list.map((p) => {
          const group = prefs.order === "az" ? "" : dayLabel(dateOf(p));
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
                <span className="all-date">
                  {new Date(dateOf(p)).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {!list.length && <p className="empty-note">Nothing matches.</p>}
    </div>
  );
}
