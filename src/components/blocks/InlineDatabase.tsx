// A database shown right inside a page (type /database), like Notion's inline databases.
// The database is its own page too (inside this one in the sidebar), so it can also be opened
// full screen, linked to, combined, etc. "/linked database" shows an existing database here instead.
import { createReactBlockSpec } from "@blocknote/react";
import { ArrowUpRight, CircleAlert, Table2 } from "lucide-react";
import { displayTitle, useStore } from "../../store.ts";
import { pageHref } from "../../lib/router.ts";
import { DatabaseView } from "../../views/DatabaseView.tsx";
import { PageIcon } from "../PageIcon.tsx";
import { editorPage } from "../editorPage.ts";
import type { View } from "../../lib/types.ts";

function InlineDatabaseView({
  blockId,
  dbId,
  views,
  hostPage,
  editable,
  onChoose,
  onViews,
  onRemove,
}: {
  blockId: string;
  dbId: string;
  /** A linked database's own views (JSON), or "" until they're first changed here. */
  views: string;
  hostPage: string | null;
  editable: boolean;
  onChoose: (id: string, views: View[]) => void;
  onViews: (views: View[]) => void;
  onRemove: () => void;
}) {
  const pages = useStore((s) => s.pages);

  if (!dbId) {
    const dbs = Object.values(pages)
      .filter((p) => p.kind === "database" && !p.trashedAt)
      .sort((a, b) => displayTitle(a).localeCompare(displayTitle(b)));
    return (
      <div className="inline-db choosing" contentEditable={false}>
        <div className="task-choose-title">
          <Table2 size={15} /> Show which database here?
        </div>
        <div className="task-choose-list">
          {dbs.map((db) => (
            <button
              key={db.id}
              className="task-choose"
              disabled={!editable}
              // A linked database starts with a copy of the database's views, then keeps its own.
              onClick={() => onChoose(db.id, db.parentId === hostPage ? [] : (db.schema?.views ?? []))}
            >
              <PageIcon page={db} size={14} /> {displayTitle(db)}
            </button>
          ))}
          {!dbs.length && <span className="muted small">There are no databases yet. Type /database to make one.</span>}
        </div>
      </div>
    );
  }

  const db = pages[dbId];
  // Shown somewhere other than its own page: this placement keeps its own views.
  const linked = !!db && db.parentId !== hostPage;
  if (!db || db.trashedAt) {
    return (
      <div className="inline-db missing" contentEditable={false}>
        <CircleAlert size={14} /> This database was deleted.
        {editable && (
          <button className="link-btn" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="inline-db" contentEditable={false}>
      <div className="inline-db-head">
        <span className="inline-db-icon">
          <PageIcon page={db} size={16} />
        </span>
        <input
          className="bare-input inline-db-title"
          value={db.title}
          placeholder="Untitled database"
          readOnly={!editable || db.locked}
          onChange={(e) => useStore.getState().update(db.id, { title: e.target.value })}
        />
        {linked && (
          <span className="linked-tag" title="Tabs, filters and sorts here are this page's own. Columns and rows are shared with the database.">
            Linked view
          </span>
        )}
        <a className="task-db" href={pageHref(db.id)} title="Open full page">
          Open <ArrowUpRight size={12} />
        </a>
      </div>
      <DatabaseView
        dbId={db.id}
        contextPageId={hostPage}
        placement={linked ? { id: blockId, views: ownViews(views), setViews: (v) => editable && onViews(v) } : undefined}
      />
    </div>
  );
}

/** A placement's saved views, or null when it has none of its own yet. */
function ownViews(json: string): View[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) && v.length && v.every((x) => x && typeof x === "object" && typeof (x as View).id === "string")
      ? (v as View[])
      : null;
  } catch {
    return null;
  }
}

export const InlineDatabaseBlock = createReactBlockSpec(
  { type: "database", propSchema: { dbId: { default: "" }, views: { default: "" } }, content: "none" },
  {
    render: ({ block, editor }) => (
      <InlineDatabaseView
        blockId={block.id}
        dbId={block.props.dbId}
        views={block.props.views}
        hostPage={editorPage(editor)}
        editable={editor.isEditable}
        onChoose={(dbId, views) =>
          editor.updateBlock(block, { props: { dbId, views: views.length ? JSON.stringify(views) : "" } })
        }
        onViews={(views) => editor.updateBlock(block, { props: { views: JSON.stringify(views) } })}
        onRemove={() => editor.removeBlocks([block])}
      />
    ),
  },
);
