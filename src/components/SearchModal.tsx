// ⌘K search across every page title and page text.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { api } from "../lib/api.ts";
import { navigate, pageHref } from "../lib/router.ts";
import { ancestors, displayTitle, useStore } from "../store.ts";
import { PageIcon } from "./PageIcon.tsx";

export function SearchModal({ onClose }: { onClose: () => void }) {
  const pages = useStore((s) => s.pages);
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState<{ id: string; snippet: string }[]>([]);
  const [sel, setSel] = useState(0);

  useEffect(() => {
    if (!q.trim()) return setRemote([]);
    const t = setTimeout(() => api.search(q.trim()).then(setRemote).catch(() => {}), 150);
    return () => clearTimeout(t);
  }, [q]);

  const results = useMemo(() => {
    const live = Object.values(pages).filter((p) => !p.trashedAt);
    if (!q.trim()) {
      return live
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 8)
        .map((p) => ({ page: p, snippet: "" }));
    }
    const needle = q.trim().toLowerCase();
    const seen = new Set<string>();
    const out: { page: (typeof live)[number]; snippet: string }[] = [];
    for (const p of live)
      if (p.title.toLowerCase().includes(needle)) {
        seen.add(p.id);
        out.push({ page: p, snippet: remote.find((r) => r.id === p.id)?.snippet ?? "" });
      }
    for (const r of remote)
      if (!seen.has(r.id) && pages[r.id] && !pages[r.id].trashedAt)
        out.push({ page: pages[r.id], snippet: r.snippet });
    return out.slice(0, 20);
  }, [q, pages, remote]);

  useEffect(() => setSel(0), [q]);

  const go = (id: string) => {
    navigate(pageHref(id));
    onClose();
  };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="search-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="search-input">
          <Search size={18} />
          <input
            autoFocus
            placeholder="Search pages…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, results.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              }
              if (e.key === "Enter" && results[sel]) go(results[sel].page.id);
            }}
          />
        </div>
        <div className="search-results">
          {!q.trim() && <div className="menu-hint">Recent</div>}
          {results.map((r, i) => {
            const path = ancestors(pages, r.page.id).map(displayTitle).join(" / ");
            return (
              <button
                key={r.page.id}
                className={`search-result ${i === sel ? "active" : ""}`}
                onMouseEnter={() => setSel(i)}
                onClick={() => go(r.page.id)}
              >
                <span className="search-icon"><PageIcon page={r.page} /></span>
                <span className="search-text">
                  <span className="search-title">
                    {displayTitle(r.page)}
                    {path && <span className="search-path"> · {path}</span>}
                  </span>
                  {r.snippet && <span className="search-snippet">…{r.snippet}…</span>}
                </span>
              </button>
            );
          })}
          {q.trim() && !results.length && <div className="menu-empty">No results</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
