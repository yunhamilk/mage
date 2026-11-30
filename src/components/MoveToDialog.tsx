// ⠿ → Move to…: pick a page, a database row, or a database (for a new row), and the block moves
// there. The same as dragging it onto a page in the sidebar or a database, for places you can't
// reach by dragging (see blockDrag.ts).
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CornerDownRight } from "lucide-react";
import { ancestors, displayTitle, useStore } from "../store.ts";
import { isTemplateRow } from "../lib/rowTemplates.ts";
import { PageIcon } from "./PageIcon.tsx";
import { closeMoveTo, moveBlocksInto, useMoveToRequest } from "./blockDrag.ts";
import type { PageMeta } from "../lib/types.ts";

export function MoveToDialog() {
  const req = useMoveToRequest();
  if (!req) return null;
  return <Picker key={req.ids.join(",")} />;
}

function Picker() {
  const req = useMoveToRequest()!;
  const pages = useStore((s) => s.pages);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const isCombined = (p: PageMeta) => p.kind === "database" && !!p.schema?.sources;
    const list = Object.values(pages).filter(
      (p) => !p.trashedAt && !isTemplateRow(p) && p.id !== req.pageId && !isCombined(p) && displayTitle(p).length > 0,
    );
    const hits = words.length
      ? list.filter((p) => {
          const hay = `${displayTitle(p)} ${ancestors(pages, p.id).map(displayTitle).join(" ")}`.toLowerCase();
          return words.every((w) => hay.includes(w));
        })
      : list;
    return hits
      .sort((a, b) => {
        const starts = (p: PageMeta) => (words[0] && displayTitle(p).toLowerCase().startsWith(words[0]) ? 0 : 1);
        return starts(a) - starts(b) || b.updatedAt.localeCompare(a.updatedAt);
      })
      .slice(0, 40);
  }, [q, pages, req.pageId]);

  const choose = (p: PageMeta) => {
    closeMoveTo();
    moveBlocksInto(req, p.kind === "database" ? { kind: "new", dbId: p.id } : { kind: "page", pageId: p.id });
  };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={closeMoveTo}>
      <div className="search-modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Move to">
        <div className="search-input">
          <CornerDownRight size={18} />
          <input
            autoFocus
            placeholder="Move to… (a page, a database row, or a database for a new row)"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeMoveTo();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, results.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              }
              if (e.key === "Enter" && results[sel]) choose(results[sel]);
            }}
          />
        </div>
        <div className="search-results">
          {!q.trim() && <div className="menu-hint">Recent</div>}
          {results.map((p, i) => {
            const path = ancestors(pages, p.id).map(displayTitle).join(" / ");
            return (
              <button
                key={p.id}
                className={`search-result ${i === sel ? "active" : ""}`}
                onMouseEnter={() => setSel(i)}
                onClick={() => choose(p)}
              >
                <span className="search-icon">
                  <PageIcon page={p} />
                </span>
                <span className="search-text">
                  <span className="search-title">
                    {displayTitle(p)}
                    {path && <span className="search-path"> · {path}</span>}
                  </span>
                  {p.kind === "database" && <span className="search-snippet">Adds it as a new row</span>}
                </span>
              </button>
            );
          })}
          {q.trim() && !results.length && <div className="menu-empty">No pages match</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
