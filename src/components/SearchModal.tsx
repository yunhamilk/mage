// ⌘K search across every page: titles, page text and database values.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { notebook } from "../engine/workspace.ts";
import { navigate, pageHref } from "../lib/router.ts";
import { ancestors, displayTitle, useStore } from "../store.ts";
import { PageIcon } from "./PageIcon.tsx";

export function SearchModal({ onClose }: { onClose: () => void }) {
  const pages = useStore((s) => s.pages);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);

  const results = useMemo(() => {
    if (!q.trim()) {
      return Object.values(pages)
        .filter((p) => !p.trashedAt)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 8)
        .map((p) => ({ page: p, snippet: "" }));
    }
    return notebook()
      .search(q.trim())
      .filter((h) => pages[h.id])
      .map((h) => ({ page: pages[h.id], snippet: h.snippet }));
  }, [q, pages]);
  const terms = useMemo(
    () => (q.toLowerCase().match(/"[^"]+"|\S+/g) ?? []).map((t) => t.replace(/^"|"$/g, "")).filter(Boolean),
    [q],
  );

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
            placeholder="Search everything: titles, text, tags…"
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
                    {highlight(displayTitle(r.page), terms)}
                    {path && <span className="search-path"> · {path}</span>}
                  </span>
                  {r.snippet && <span className="search-snippet">{highlight(r.snippet, terms)}</span>}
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

/** Marks the searched words in a piece of text. */
function highlight(text: string, terms: string[]): ReactNode {
  if (!terms.length) return text;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}
