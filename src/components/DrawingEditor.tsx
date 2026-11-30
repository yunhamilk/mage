// The drawing window, GoodNotes-style: a big sheet to draw on, with a pen and highlighter (any size
// and any color), an eraser, pictures you can add, move and resize, and undo. It opens from a drawing
// in a page and saves as you go.
//
// Pictures: the Picture button, pasting (⌘V), or dropping image files onto the sheet.
// Keys: P pen, H highlighter, E eraser, V select, ⌘Z undo, ⇧⌘Z redo, Delete removes the selected
// picture, Esc closes.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Eraser, Highlighter, ImagePlus, MousePointer2, Pen, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { notebook } from "../engine/workspace.ts";
import { useFileUrl } from "./FilesValue.tsx";
import {
  WIDTH,
  colorOf,
  imageAt,
  isHexColor,
  placeImage,
  strokePath,
  touches,
  type DrawImage,
  type DrawingDoc,
  type Stroke,
} from "../lib/drawing.ts";

type Tool = "pen" | "highlighter" | "eraser" | "select";

interface Prefs {
  pen: { color: string; size: number };
  highlighter: { color: string; size: number };
  eraser: { size: number };
  /** Your own colors, newest first. */
  recent: string[];
}

const PEN_SWATCHES = ["ink", "#e03e3e", "#d9730d", "#f5c400", "#0f7b6c", "#2383e2", "#9065b0", "#e255a1"];
const HIGHLIGHT_SWATCHES = ["#ffe066", "#b2f2bb", "#a5d8ff", "#ffc9de", "#ffd8a8", "#d0bfff"];
const SIZE_RANGE: Record<"pen" | "highlighter" | "eraser", [number, number]> = { pen: [1, 30], highlighter: [3, 40], eraser: [2, 40] };
const PREFS_KEY = "notebook.drawing.tools";
const DEFAULT_PREFS: Prefs = {
  pen: { color: "ink", size: 3 },
  highlighter: { color: "#ffe066", size: 10 },
  eraser: { size: 10 },
  recent: [],
};

function readPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return {
      pen: { ...DEFAULT_PREFS.pen, ...p.pen },
      highlighter: { ...DEFAULT_PREFS.highlighter, ...p.highlighter },
      eraser: { ...DEFAULT_PREFS.eraser, ...p.eraser },
      recent: Array.isArray(p.recent) ? p.recent.filter(isHexColor).slice(0, 8) : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const GROW = 350;

/** Pictures and strokes, for the drawing window and for previews in pages. */
export function DrawingLayers({ doc, current }: { doc: Pick<DrawingDoc, "strokes" | "images">; current?: Stroke | null }) {
  return (
    <>
      {doc.images.map((m) => (
        <SheetImage key={m.id} img={m} />
      ))}
      {/* Highlighter under the ink, so writing stays crisp. */}
      {[false, true].map((ink) =>
        [...doc.strokes, ...(current ? [current] : [])]
          .filter((s) => !s.h === ink)
          .map((s, i) => <path key={`${ink}${i}`} d={strokePath(s)} fill={colorOf(s.c)} opacity={s.h ? 0.45 : 1} />),
      )}
    </>
  );
}

function SheetImage({ img }: { img: DrawImage }) {
  const src = useFileUrl(img.url);
  if (!src) return <rect x={img.x} y={img.y} width={img.w} height={img.h} fill="currentColor" opacity={0.06} />;
  return <image href={src} x={img.x} y={img.y} width={img.w} height={img.h} preserveAspectRatio="none" />;
}

async function naturalSize(file: Blob): Promise<{ w: number; h: number }> {
  try {
    const bmp = await createImageBitmap(file);
    const size = { w: bmp.width, h: bmp.height };
    bmp.close();
    return size;
  } catch {
    return { w: 0, h: 0 };
  }
}

type Gesture =
  | { kind: "draw" }
  | { kind: "erase" }
  | { kind: "move"; id: string; dx: number; dy: number }
  | { kind: "resize"; id: string; x: number; y: number; ratio: number };

export function DrawingEditor({
  initial,
  readOnly,
  onSave,
  onClose,
}: {
  initial: DrawingDoc;
  readOnly: boolean;
  onSave: (doc: DrawingDoc) => void;
  onClose: () => void;
}) {
  const empty = !initial.strokes.length && !initial.images.length;
  // A new drawing starts as a full sheet (about the shape of a sheet of paper).
  const start: DrawingDoc = { ...initial, height: empty ? Math.max(initial.height, 990) : initial.height };
  const [shown, setShown] = useState<DrawingDoc>(start);
  const doc = useRef<DrawingDoc>(start); // the last saved-to-history state
  const live = useRef<DrawingDoc>(start); // what's on screen during a gesture
  const past = useRef<DrawingDoc[]>([]);
  const future = useRef<DrawingDoc[]>([]);
  const [current, setCurrent] = useState<Stroke | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [prefs, setPrefsState] = useState<Prefs>(readPrefs);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  const setPrefs = (p: Prefs) => {
    setPrefsState(p);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch {
      /* ignore */
    }
  };

  // ----- saving and undo -----
  const save = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    onSave(doc.current);
  };
  const show = (d: DrawingDoc) => {
    live.current = d;
    setShown(d);
  };
  const changed = (d: DrawingDoc) => {
    doc.current = d;
    show(d);
    dirty.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, 800);
  };
  const commit = (d: DrawingDoc) => {
    if (d === doc.current) return;
    past.current.push(doc.current);
    if (past.current.length > 300) past.current.shift();
    future.current = [];
    changed(d);
  };
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(doc.current);
    setSelected(null);
    changed(prev);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(doc.current);
    changed(next);
  };
  const close = () => {
    save();
    onClose();
  };

  // ----- where things are -----
  const unitsPerPx = () => WIDTH / (svg.current?.getBoundingClientRect().width || WIDTH);
  const point = (e: { clientX: number; clientY: number }) => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10] as const;
  };
  /** The middle of what's on screen, in sheet units. */
  const visibleMiddle = () => {
    const r = svg.current?.getBoundingClientRect();
    const box = scroller.current?.getBoundingClientRect();
    if (!r || !box) return 100;
    return ((box.top + box.height / 2 - r.top) * WIDTH) / r.width;
  };

  // ----- pictures -----
  const addPictures = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length || readOnly) return;
    setBusy(true);
    try {
      let next = doc.current;
      let y = Math.max(20, visibleMiddle() - 150);
      let last = "";
      for (const f of images) {
        const ext = f.name.includes(".") ? f.name.split(".").pop()! : (f.type.split("/")[1] ?? "png");
        const url = await notebook().putFile(f, ext);
        const spot = placeImage(await naturalSize(f), y);
        last = crypto.randomUUID();
        next = { ...next, images: [...next.images, { id: last, url, ...spot }] };
        y += spot.h + 24;
      }
      const bottom = Math.max(...next.images.map((m) => m.y + m.h));
      if (bottom > next.height - 40) next = { ...next, height: Math.ceil(bottom + GROW) };
      commit(next);
      setTool("select");
      setSelected(last);
    } catch {
      alert("Couldn't add that picture. Check there's space on your computer and try again.");
    } finally {
      setBusy(false);
    }
  };

  // ----- keys, pasting, closing -----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea");
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (selected) setSelected(null);
        else close();
        return;
      }
      if (typing || readOnly) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.key === "Backspace" || e.key === "Delete") && selected) {
        e.preventDefault();
        commit({ ...doc.current, images: doc.current.images.filter((m) => m.id !== selected) });
        setSelected(null);
      } else if (!mod && !e.altKey) {
        const t = ({ p: "pen", h: "highlighter", e: "eraser", v: "select" } as Record<string, Tool>)[e.key.toLowerCase()];
        if (t) setTool(t);
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea")) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.some((f) => f.type.startsWith("image/"))) {
        e.preventDefault();
        void addPictures(files);
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("paste", onPaste);
    };
  });
  // Save anything left when the window goes away.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => save(), []);

  // ----- drawing -----
  const settings = tool === "highlighter" ? prefs.highlighter : prefs.pen;
  const eraseAt = (x: number, y: number) => {
    const r = prefs.eraser.size;
    const cur = live.current;
    const strokes = cur.strokes.filter((s) => !touches(s, x, y, r));
    if (strokes.length !== cur.strokes.length) show({ ...cur, strokes });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (readOnly || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const [x, y] = point(e);
    if (tool === "select") {
      const sel = shown.images.find((m) => m.id === selected);
      const handle = 12 * unitsPerPx();
      if (sel && Math.abs(x - (sel.x + sel.w)) <= handle && Math.abs(y - (sel.y + sel.h)) <= handle) {
        gesture.current = { kind: "resize", id: sel.id, x: sel.x, y: sel.y, ratio: sel.h / sel.w };
        return;
      }
      const hit = imageAt(shown.images, x, y);
      setSelected(hit?.id ?? null);
      if (hit) gesture.current = { kind: "move", id: hit.id, dx: x - hit.x, dy: y - hit.y };
      return;
    }
    if (tool === "eraser") {
      gesture.current = { kind: "erase" };
      eraseAt(x, y);
      return;
    }
    gesture.current = { kind: "draw" };
    rememberColor(settings.color);
    const pressure = e.pointerType === "pen" ? [Math.round(e.pressure * 100) / 100] : undefined;
    setCurrent({
      c: settings.color,
      w: settings.size,
      ...(tool === "highlighter" ? { h: 1 as const } : {}),
      p: [x, y],
      ...(pressure ? { r: pressure } : {}),
    });
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    if (g.kind === "draw") {
      const pts: number[] = [];
      const pr: number[] = [];
      for (const ev of events.length ? events : [e.nativeEvent]) {
        const [x, y] = point(ev);
        pts.push(x, y);
        pr.push(Math.round(ev.pressure * 100) / 100);
      }
      setCurrent((c) => (c ? { ...c, p: [...c.p, ...pts], ...(c.r ? { r: [...c.r, ...pr] } : {}) } : c));
    } else if (g.kind === "erase") {
      for (const ev of events.length ? events : [e.nativeEvent]) eraseAt(...point(ev));
    } else {
      const [x, y] = point(e);
      const cur = live.current;
      const images = cur.images.map((m) => {
        if (m.id !== g.id) return m;
        if (g.kind === "move") return { ...m, x: Math.round(x - g.dx), y: Math.round(y - g.dy) };
        const w = Math.max(30, Math.round(x - g.x));
        return { ...m, w, h: Math.round(w * g.ratio) };
      });
      show({ ...cur, images });
    }
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === "draw") {
      if (!current) return;
      const stroke = current;
      setCurrent(null);
      let next = { ...doc.current, strokes: [...doc.current.strokes, stroke] };
      // Drawing near the bottom adds more sheet.
      let lowest = 0;
      for (let i = 1; i < stroke.p.length; i += 2) lowest = Math.max(lowest, stroke.p[i]);
      if (lowest > next.height - 80) next = { ...next, height: Math.ceil(lowest + GROW) };
      commit(next);
      return;
    }
    // Erasing, moving and resizing were shown as they happened; now they count as one step.
    const cur = live.current;
    const bottom = Math.max(0, ...cur.images.map((m) => m.y + m.h));
    commit(bottom > cur.height - 40 ? { ...cur, height: Math.ceil(bottom + GROW) } : cur);
  };

  const pickColor = (color: string) => {
    const key = tool === "highlighter" ? "highlighter" : "pen";
    setPrefs({ ...prefs, [key]: { ...prefs[key], color } });
    if (tool === "eraser" || tool === "select") setTool("pen");
  };
  /** Your own colors are remembered once you draw with them (not every shade passed in the picker). */
  const rememberColor = (color: string) => {
    const c = color.toLowerCase();
    if (!isHexColor(c) || [...PEN_SWATCHES, ...HIGHLIGHT_SWATCHES].includes(c) || prefs.recent[0] === c) return;
    setPrefs({ ...prefs, recent: [c, ...prefs.recent.filter((x) => x !== c)].slice(0, 8) });
  };
  const setSize = (size: number) => {
    const key = tool === "highlighter" ? "highlighter" : tool === "eraser" ? "eraser" : "pen";
    setPrefs({ ...prefs, [key]: { ...prefs[key], size } });
  };

  const sel = shown.images.find((m) => m.id === selected);
  const upx = unitsPerPx();
  const sizeKey = tool === "highlighter" ? "highlighter" : tool === "eraser" ? "eraser" : "pen";
  const size = tool === "eraser" ? prefs.eraser.size : settings.size;
  const swatches = tool === "highlighter" ? HIGHLIGHT_SWATCHES : PEN_SWATCHES;
  const colorNow = settings.color;
  const shownSwatches = [...swatches, ...prefs.recent.filter((c) => !swatches.includes(c))];
  /** A color that isn't one of the buttons (picked with the color picker or typed). */
  const ownColor = isHexColor(colorNow) && !shownSwatches.includes(colorNow);

  return createPortal(
    <div className="dw-backdrop" role="dialog" aria-label="Drawing">
      <div className="dw-bar">
        {readOnly ? (
          <span className="dw-note">This page is locked, so the drawing can only be viewed.</span>
        ) : (
          <>
            <span className="dw-group">
              <ToolButton on={tool === "pen"} title="Pen (P)" onClick={() => setTool("pen")}>
                <Pen size={17} />
              </ToolButton>
              <ToolButton on={tool === "highlighter"} title="Highlighter (H)" onClick={() => setTool("highlighter")}>
                <Highlighter size={17} />
              </ToolButton>
              <ToolButton on={tool === "eraser"} title="Eraser (E)" onClick={() => setTool("eraser")}>
                <Eraser size={17} />
              </ToolButton>
              <ToolButton on={tool === "select"} title="Select and move pictures (V)" onClick={() => setTool("select")}>
                <MousePointer2 size={17} />
              </ToolButton>
              <ToolButton on={false} title="Add a picture (or paste, or drop one on the sheet)" onClick={() => fileInput.current?.click()}>
                <ImagePlus size={17} />
              </ToolButton>
            </span>

            {(tool === "pen" || tool === "highlighter") && (
              <span className="dw-group dw-colors">
                {shownSwatches.map((c) => (
                  <button
                    key={c}
                    className={`dw-swatch ${colorNow === c ? "on" : ""}`}
                    title={c === "ink" ? "Black (white in dark mode)" : c}
                    style={{ color: colorOf(c) === "currentColor" ? undefined : c }}
                    onClick={() => pickColor(c)}
                  >
                    <span />
                  </button>
                ))}
                <label className={`dw-custom ${ownColor ? "on" : ""}`} title="Any color">
                  <span className="dw-custom-swatch" style={{ background: ownColor ? colorNow : undefined }} />
                  <input
                    type="color"
                    value={isHexColor(colorNow) ? colorNow : "#000000"}
                    onChange={(e) => pickColor(e.target.value)}
                    aria-label="Pick any color"
                  />
                </label>
                <HexInput value={isHexColor(colorNow) ? colorNow : ""} onPick={pickColor} />
              </span>
            )}

            {tool !== "select" && (
              <span className="dw-group dw-size" title="Size">
                <span
                  className="dw-size-dot"
                  style={{
                    width: Math.max(3, Math.min(26, size * (tool === "highlighter" ? 1.2 : tool === "eraser" ? 1 : 1.6))),
                    height: Math.max(3, Math.min(26, size * (tool === "highlighter" ? 1.2 : tool === "eraser" ? 1 : 1.6))),
                    background: tool === "eraser" ? "transparent" : colorOf(colorNow),
                    opacity: tool === "highlighter" ? 0.6 : 1,
                  }}
                />
                <input
                  type="range"
                  min={SIZE_RANGE[sizeKey][0]}
                  max={SIZE_RANGE[sizeKey][1]}
                  value={size}
                  onChange={(e) => setSize(Number(e.target.value))}
                  aria-label="Size"
                />
                <span className="dw-size-num">{size}</span>
              </span>
            )}

            {tool === "select" && (
              <span className="dw-group">
                {sel ? (
                  <button
                    className="dw-text-btn"
                    onClick={() => {
                      commit({ ...doc.current, images: doc.current.images.filter((m) => m.id !== sel.id) });
                      setSelected(null);
                    }}
                  >
                    <Trash2 size={14} /> Remove picture
                  </button>
                ) : (
                  <span className="dw-note">Click a picture to move it; drag its corner to resize.</span>
                )}
              </span>
            )}

            <span className="spacer" />
            {busy && <span className="dw-note">Adding…</span>}
            <span className="dw-group">
              <ToolButton on={false} title="Undo (⌘Z)" disabled={!past.current.length} onClick={undo}>
                <Undo2 size={17} />
              </ToolButton>
              <ToolButton on={false} title="Redo (⇧⌘Z)" disabled={!future.current.length} onClick={redo}>
                <Redo2 size={17} />
              </ToolButton>
              <ToolButton
                on={false}
                title="Clear the drawing"
                disabled={!shown.strokes.length && !shown.images.length}
                onClick={() => {
                  if (confirm("Clear this drawing? (You can undo it.)")) {
                    setSelected(null);
                    commit({ ...doc.current, strokes: [], images: [] });
                  }
                }}
              >
                <Trash2 size={17} />
              </ToolButton>
            </span>
          </>
        )}
        <button className="btn primary sm dw-done" onClick={close} title="Close (Esc). Everything is saved as you draw.">
          Done
        </button>
      </div>

      <div
        className="dw-scroll"
        ref={scroller}
        onDragOver={(e) => {
          if (!readOnly && e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          if (readOnly || !e.dataTransfer.files.length) return;
          e.preventDefault();
          void addPictures([...e.dataTransfer.files]);
        }}
      >
        <div className="dw-sheet">
          <svg
            ref={svg}
            className={`dw-canvas tool-${tool} ${readOnly ? "read-only" : ""}`}
            viewBox={`0 0 ${WIDTH} ${shown.height}`}
            style={{ aspectRatio: `${WIDTH} / ${shown.height}` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            // Pictures shouldn't start the browser's own drag-and-drop (it would stop moving and drawing).
            onDragStart={(e) => e.preventDefault()}
          >
            <DrawingLayers doc={shown} current={current} />
            {sel && tool === "select" && (
              <g className="dw-selection">
                <rect x={sel.x} y={sel.y} width={sel.w} height={sel.h} fill="none" strokeWidth={1.5 * upx} strokeDasharray={`${5 * upx} ${4 * upx}`} />
                <circle cx={sel.x + sel.w} cy={sel.y + sel.h} r={7 * upx} strokeWidth={1.5 * upx} />
              </g>
            )}
          </svg>
          {!readOnly && (
            <button className="dw-more" onClick={() => commit({ ...doc.current, height: doc.current.height + GROW })}>
              <Plus size={14} /> More space
            </button>
          )}
        </div>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void addPictures([...e.target.files]);
          e.target.value = "";
        }}
      />
    </div>,
    document.body,
  );
}

function ToolButton({
  on,
  title,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button className={`dw-btn ${on ? "on" : ""}`} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

/** Type a color code like #ff8800. */
function HexInput({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className="input dw-hex"
      value={text}
      placeholder="#hex"
      spellCheck={false}
      maxLength={7}
      aria-label="Color code"
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim();
        const hex = v.startsWith("#") ? v : `#${v}`;
        if (isHexColor(hex)) onPick(hex.toLowerCase());
      }}
      onBlur={() => setText(value)}
    />
  );
}
