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

function InlineDatabaseView({
  dbId,
  hostPage,
  editable,
  onChoose,
  onRemove,
}: {
  dbId: string;
  hostPage: string | null;
  editable: boolean;
  onChoose: (id: string) => void;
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
            <button key={db.id} className="task-choose" disabled={!editable} onClick={() => onChoose(db.id)}>
              <PageIcon page={db} size={14} /> {displayTitle(db)}
            </button>
          ))}
          {!dbs.length && <span className="muted small">There are no databases yet. Type /database to make one.</span>}
        </div>
      </div>
    );
  }

  const db = pages[dbId];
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
        <a className="task-db" href={pageHref(db.id)} title="Open full page">
          Open <ArrowUpRight size={12} />
        </a>
      </div>
      <DatabaseView dbId={db.id} contextPageId={hostPage} />
    </div>
  );
}

export const InlineDatabaseBlock = createReactBlockSpec(
  { type: "database", propSchema: { dbId: { default: "" } }, content: "none" },
  {
    render: ({ block, editor }) => (
      <InlineDatabaseView
        dbId={block.props.dbId}
        hostPage={editorPage(editor)}
        editable={editor.isEditable}
        onChoose={(dbId) => editor.updateBlock(block, { props: { dbId } })}
        onRemove={() => editor.removeBlocks([block])}
      />
    ),
  },
);
