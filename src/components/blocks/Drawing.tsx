// A drawing in a page: pages to write and draw on, like a notebook's (see DrawingEditor.tsx). It
// shows as a small box with its first pages; click it to open the drawing window, GoodNotes-style.
// Right-click (two-finger click) for "Show full drawing", which shows every page in the page instead
// (and back).
// Strokes, pictures, text and pages are saved in the block itself, so drawings travel with the page.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createReactBlockSpec } from "@blocknote/react";
import { Maximize2, Minimize2, PenTool, Trash2 } from "lucide-react";
import { DrawingEditor } from "../DrawingEditor.tsx";
import { PagePreview } from "../DrawingPage.tsx";
import { usePapers } from "../papers.ts";
import { isEmpty, itemsOn, readDrawing, writeDrawing, type DrawingDoc, type DrawingProps } from "../../lib/drawing.ts";
import { paperById } from "../../lib/paper.ts";

// Drawings just added with /draw open straight away.
const openOnMount = new Set<string>();
export const openDrawingWhenShown = (blockId: string) => openOnMount.add(blockId);

type Display = "box" | "full";

function DrawingView({
  blockId,
  props,
  display,
  editable,
  onSave,
  onDisplay,
  onRemove,
  onClosed,
}: {
  blockId: string;
  props: DrawingProps;
  display: Display;
  editable: boolean;
  onSave: (doc: DrawingDoc) => void;
  onDisplay: (d: Display) => void;
  onRemove: () => void;
  /** After the drawing window closes. */
  onClosed: () => void;
}) {
  const { strokes, images, texts, pages, paper } = props;
  const doc = useMemo(() => readDrawing({ strokes, images, texts, pages, paper }), [strokes, images, texts, pages, paper]);
  const { custom, defaultId } = usePapers();
  const [open, setOpen] = useState(() => openOnMount.has(blockId));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    openOnMount.delete(blockId);
  }, [blockId]);

  const paperOf = (id?: string) => paperById(id || doc.paper || defaultId, custom);
  const empty = isEmpty(doc);
  const count = doc.pages.length;
  const menuAt = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY });
  };
  const hint = "Click to draw · right-click (two-finger click) for more";

  return (
    <div className={`drawing-block ${display}`} contentEditable={false}>
      {display === "full" ? (
        <button className="drawing-full" onClick={() => setOpen(true)} onContextMenu={menuAt} title={hint}>
          {doc.pages.map((p) => (
            <PagePreview key={p.id} className="drawing-full-page" items={itemsOn(doc, p.id)} paper={paperOf(p.paper)} />
          ))}
        </button>
      ) : (
        <button className="drawing-box" onClick={() => setOpen(true)} onContextMenu={menuAt} title={hint}>
          <span className="drawing-pages">
            {doc.pages.slice(0, 3).map((p) => (
              <PagePreview key={p.id} className="drawing-thumb" items={itemsOn(doc, p.id)} paper={paperOf(p.paper)} />
            ))}
          </span>
          {empty && (
            <span className="drawing-empty">
              <PenTool size={16} /> Click to draw
            </span>
          )}
          <span className="drawing-label">
            <PenTool size={11} /> Drawing{count > 1 ? ` · ${count} pages` : ""}
          </span>
        </button>
      )}
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <button className="menu-item" onClick={() => (setMenu(null), setOpen(true))}>
            <span className="menu-icon">
              <PenTool size={14} />
            </span>
            <span className="menu-label">{editable ? "Open drawing" : "View drawing"}</span>
          </button>
          {editable && (
            <button className="menu-item" onClick={() => (setMenu(null), onDisplay(display === "full" ? "box" : "full"))}>
              <span className="menu-icon">{display === "full" ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</span>
              <span className="menu-label">{display === "full" ? "Show as a small box" : "Show full drawing"}</span>
            </button>
          )}
          {editable && (
            <>
              <div className="menu-sep" />
              <button
                className="menu-item danger"
                onClick={() => {
                  setMenu(null);
                  if (empty) onRemove();
                  else if (confirm("Delete this drawing?")) onRemove();
                }}
              >
                <span className="menu-icon">
                  <Trash2 size={14} />
                </span>
                <span className="menu-label">Delete drawing</span>
              </button>
            </>
          )}
        </ContextMenu>
      )}
      {open && (
        <DrawingEditor
          initial={doc}
          readOnly={!editable}
          onSave={onSave}
          onClose={() => {
            setOpen(false);
            onClosed();
          }}
        />
      )}
    </div>
  );
}

/** A small menu where you right-clicked. */
function ContextMenu({ x, y, onClose, children }: { x: number; y: number; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => {
    const el = ref.current;
    if (el) {
      const r = el.getBoundingClientRect();
      setPos({
        left: Math.max(8, Math.min(x, innerWidth - r.width - 8)),
        top: Math.max(8, Math.min(y, innerHeight - r.height - 8)),
      });
    }
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", away, true);
    document.addEventListener("contextmenu", away, true);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      document.removeEventListener("mousedown", away, true);
      document.removeEventListener("contextmenu", away, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [x, y, onClose]);
  return createPortal(
    <div ref={ref} className="popover context-menu" style={{ left: pos.left, top: pos.top, width: 210 }} role="menu">
      {children}
    </div>,
    document.body,
  );
}

export const DrawingBlock = createReactBlockSpec(
  {
    type: "drawing",
    propSchema: {
      strokes: { default: "[]" },
      images: { default: "[]" },
      texts: { default: "[]" },
      /** The pages, each with its own paper if it has one (JSON). Older drawings have none until opened. */
      pages: { default: "[]" },
      /** The drawing's paper; "" = the paper for all drawings (Settings → Drawings). */
      paper: { default: "" },
      /** (Older drawings: how tall their one long sheet was.) */
      height: { default: 300 },
      /** "box": a small preview to click; "full": every page in the page. */
      display: { default: "box" },
    },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <DrawingView
        blockId={block.id}
        props={block.props}
        display={block.props.display === "full" ? "full" : "box"}
        editable={editor.isEditable}
        onSave={(doc) => editor.updateBlock(block, { props: writeDrawing(doc) })}
        onDisplay={(display) => editor.updateBlock(block, { props: { display } })}
        onRemove={() => editor.removeBlocks([block])}
        onClosed={() => {
          // Back in the page, the cursor goes on the line under the drawing, rather than leaving the
          // drawing picked (highlighted).
          try {
            const next = editor.getNextBlock(block.id);
            if (next && Array.isArray(next.content)) editor.setTextCursorPosition(next.id, "start");
            else editor.domElement?.blur();
          } catch {
            /* the drawing was deleted meanwhile */
          }
        }}
      />
    ),
  },
);
