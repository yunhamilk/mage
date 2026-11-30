// Earlier versions of a page: pick one to look at, and put it back if you want.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { notebook } from "../engine/workspace.ts";
import { BlocksPreview } from "./Editor.tsx";

function when(iso: string) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? `Today ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
    : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function HistoryDialog({
  pageId,
  onClose,
  onRestore,
}: {
  pageId: string;
  onClose: () => void;
  onRestore: (content: unknown[]) => void;
}) {
  const [versions, setVersions] = useState<{ at: string; content: unknown[] }[] | null>(null);
  const [sel, setSel] = useState(0);
  useEffect(() => {
    notebook()
      .history(pageId)
      .then(setVersions)
      .catch(() => setVersions([]));
  }, [pageId]);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="dialog history-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>Version history</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {versions === null ? null : versions.length === 0 ? (
          <p>
            No earlier versions yet. A version is saved each time you start editing this page (at most every 10
            minutes), and the last 50 are kept on this computer.
          </p>
        ) : (
          <div className="history-body">
            <ul className="history-list">
              {versions.map((v, i) => (
                <li key={v.at + i}>
                  <button className={i === sel ? "active" : ""} onClick={() => setSel(i)}>
                    {when(v.at)}
                  </button>
                </li>
              ))}
            </ul>
            <div className="history-preview">
              <BlocksPreview key={sel} content={versions[sel].content} />
            </div>
          </div>
        )}
        {versions && versions.length > 0 && (
          <div className="dialog-actions">
            <span className="muted small spacer">The current version is kept in history too, so you can switch back.</span>
            <button className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn primary"
              onClick={() => {
                onRestore(versions[sel].content);
                onClose();
              }}
            >
              Restore this version
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
