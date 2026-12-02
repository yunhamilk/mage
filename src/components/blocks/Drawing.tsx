// A drawing in a page. It shows as a small preview box; click it to open the drawing window
// (components/DrawingEditor.tsx), GoodNotes-style. Right-click (two-finger click) for "Show full
// drawing", which shows the whole drawing in the page instead (and back).
// Strokes and pictures are saved in the block itself, so drawings travel with the page.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createReactBlockSpec } from "@blocknote/react";
import { Maximize2, Minimize2, PenTool, Trash2 } from "lucide-react";
import { DrawingEditor, DrawingLayers } from "../DrawingEditor.tsx";
import { WIDTH, contentBounds, parseImages, parseStrokes, type DrawingDoc } from "../../lib/drawing.ts";

// Drawings just added with /draw open straight away.
const openOnMount = new Set<string>();
export const openDrawingWhenShown = (blockId: string) => openOnMount.add(blockId);

type Display = "box" | "full";

function DrawingView({
  blockId,
  strokesJson,
  imagesJson,
  height,
  display,
  editable,
  onSave,
  onDisplay,
  onRemove,
  onClosed,
}: {
  blockId: string;
  strokesJson: string;
  imagesJson: string;
  height: number;
  display: Display;
  editable: boolean;
  onSave: (doc: DrawingDoc) => void;
  onDisplay: (d: Display) => void;
  onRemove: () => void;
  /** After the drawing window closes. */
  onClosed: () => void;
}) {
  const strokes = useMemo(() => parseStrokes(strokesJson), [strokesJson]);
  const images = useMemo(() => parseImages(imagesJson), [imagesJson]);
  const [open, setOpen] = useState(() => openOnMount.has(blockId));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    openOnMount.delete(blockId);
  }, [blockId]);

  const doc: DrawingDoc = { strokes, images, height };
  const bounds = contentBounds(doc);
  // The full view stops a little below the last mark, rather than showing the empty rest of the sheet.
  const fullHeight = Math.min(height, Math.max(200, Math.ceil((bounds ? bounds.y + bounds.h : 0) + 40)));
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
          <svg viewBox={`0 0 ${WIDTH} ${fullHeight}`} style={{ aspectRatio: `${WIDTH} / ${fullHeight}` }}>
            <DrawingLayers doc={doc} />
          </svg>
        </button>
      ) : (
        <button className="drawing-box" onClick={() => setOpen(true)} onContextMenu={menuAt} title={hint}>
          {bounds ? (
            <svg viewBox={`${bounds.x - 16} ${bounds.y - 16} ${bounds.w + 32} ${bounds.h + 32}`} preserveAspectRatio="xMidYMid meet">
              <DrawingLayers doc={doc} />
            </svg>
          ) : (
            <span className="drawing-empty">
              <PenTool size={18} /> Click to draw
            </span>
          )}
          <span className="drawing-label">
            <PenTool size={11} /> Drawing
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
                  if (!strokes.length && !images.length) onRemove();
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
      {open && <DrawingEditor initial={doc} readOnly={!editable} onSave={onSave} onClose={() => (setOpen(false), onClosed())} />}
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
      height: { default: 300 },
      /** "box": a small preview to click; "full": the whole drawing in the page. */
      display: { default: "box" },
    },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <DrawingView
        blockId={block.id}
        strokesJson={block.props.strokes}
        imagesJson={block.props.images}
        height={block.props.height}
        display={block.props.display === "full" ? "full" : "box"}
        editable={editor.isEditable}
        onSave={(doc) =>
          editor.updateBlock(block, {
            props: { strokes: JSON.stringify(doc.strokes), images: JSON.stringify(doc.images), height: doc.height },
          })
        }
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
