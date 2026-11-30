import { RotateCcw, Trash2 } from "lucide-react";
import { displayTitle, useStore } from "../store.ts";
import { PageIcon } from "../components/PageIcon.tsx";

export function Trash() {
  const pages = useStore((s) => s.pages);
  const { restore, purge } = useStore.getState();
  // Show only the page that was trashed, not everything that went with it.
  const items = Object.values(pages)
    .filter((p) => p.trashedAt && !(p.parentId && pages[p.parentId]?.trashedAt))
    .sort((a, b) => (b.trashedAt ?? "").localeCompare(a.trashedAt ?? ""));

  return (
    <div className="simple-page trash-page">
      <h1>Trash</h1>
      <p className="muted">Pages stay here until you delete them forever.</p>
      {items.length ? (
        <ul className="trash-list">
          {items.map((p) => (
            <li key={p.id} className="trash-item">
              <span><PageIcon page={p} /></span>
              <span className="trash-title">
                {displayTitle(p)}
                {p.parentId && pages[p.parentId] && (
                  <span className="muted"> in {displayTitle(pages[p.parentId])}</span>
                )}
              </span>
              <button className="btn ghost sm" onClick={() => restore(p.id)}>
                <RotateCcw size={14} /> Restore
              </button>
              <button
                className="btn ghost sm danger"
                onClick={() => {
                  if (confirm(`Delete "${displayTitle(p)}" forever? This can't be undone.`)) purge(p.id);
                }}
              >
                <Trash2 size={14} /> Delete forever
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-note">Trash is empty.</p>
      )}
    </div>
  );
}
