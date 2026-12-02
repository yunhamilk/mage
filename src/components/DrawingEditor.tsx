// The drawing window, GoodNotes-style: pages (each with its paper: lines, a grid, dots… see
// lib/paper.ts) to write on with a pen and highlighter (any size and color), an eraser, typed text,
// pictures you can add, move and resize, and undo. It opens from a drawing in a page and saves as
// you go.
//
// Pictures: the Picture button, pasting (⌘V), or dropping image files onto a page.
// Text: the T tool, then click (or tap) where to type; click text with it to change it.
// Paper: the Paper button, for this page, this drawing, or all drawings; or make your own.
// Keys: P pen, H highlighter, E eraser, T text, V select, ⌘Z undo, ⇧⌘Z redo, Delete removes what's
// selected, Esc closes.
// With a stylus (Apple Pencil), only the stylus draws and fingers scroll the pages.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Eraser,
  Highlighter,
  ImagePlus,
  MousePointer2,
  NotebookText,
  Pen,
  Plus,
  Redo2,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { notebook } from "../engine/workspace.ts";
import { DrawingLayers, textLines } from "./DrawingPage.tsx";
import { PaperGrid, PaperLayer } from "./Paper.tsx";
import { PaperMaker } from "./PaperMaker.tsx";
import { deletePaper, savePaper, setDefaultPaper, usePapers } from "./papers.ts";
import {
  PAGE_H,
  WIDTH,
  colorOf,
  fitToPaper,
  imageAt,
  isEmpty,
  isHexColor,
  itemsOn,
  lineHeight,
  newPageId,
  placeImage,
  textAt,
  touches,
  type DrawPage,
  type DrawText,
  type DrawingDoc,
  type Stroke,
} from "../lib/drawing.ts";
import { BUILT_IN_PAPERS, gridOffset, inkFor, paperById, type Paper } from "../lib/paper.ts";

export { DrawingLayers } from "./DrawingPage.tsx";

type Tool = "pen" | "highlighter" | "eraser" | "select" | "text";

interface Prefs {
  pen: { color: string; size: number };
  highlighter: { color: string; size: number };
  eraser: { size: number };
  text: { color: string; size: number };
  /** Your own colors, newest first. */
  recent: string[];
}

const PEN_SWATCHES = ["ink", "#e03e3e", "#d9730d", "#f5c400", "#0f7b6c", "#2383e2", "#9065b0", "#e255a1"];
const HIGHLIGHT_SWATCHES = ["#ffe066", "#b2f2bb", "#a5d8ff", "#ffc9de", "#ffd8a8", "#d0bfff"];
const SIZE_RANGE: Record<"pen" | "highlighter" | "eraser" | "text", [number, number]> = {
  pen: [1, 30],
  highlighter: [3, 40],
  eraser: [2, 40],
  text: [10, 60],
};
const PREFS_KEY = "notebook.drawing.tools";
const DEFAULT_PREFS: Prefs = {
  pen: { color: "ink", size: 3 },
  highlighter: { color: "#ffe066", size: 10 },
  eraser: { size: 10 },
  text: { color: "ink", size: 20 },
  recent: [],
};

function readPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return {
      pen: { ...DEFAULT_PREFS.pen, ...p.pen },
      highlighter: { ...DEFAULT_PREFS.highlighter, ...p.highlighter },
      eraser: { ...DEFAULT_PREFS.eraser, ...p.eraser },
      text: { ...DEFAULT_PREFS.text, ...p.text },
      recent: Array.isArray(p.recent) ? p.recent.filter(isHexColor).slice(0, 8) : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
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

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Typed text's height, from its lines. */
const withHeight = (t: DrawText): DrawText => ({ ...t, h: Math.max(1, textLines(t).length) * lineHeight(t) });

type Selection = { kind: "image" | "text"; id: string } | null;
type Gesture =
  | { kind: "draw"; pg: string }
  | { kind: "erase"; pg: string }
  | { kind: "move"; pg: string; what: "image" | "text"; id: string; dx: number; dy: number }
  | { kind: "resize"; pg: string; id: string; x: number; y: number; ratio: number }
  | { kind: "tap"; pg: string; x: number; y: number; sx: number; sy: number };
type Scope = "page" | "drawing" | "all";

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
  const [shown, setShown] = useState<DrawingDoc>(initial);
  const doc = useRef<DrawingDoc>(initial); // the last saved-to-history state
  const live = useRef<DrawingDoc>(initial); // what's on screen during a gesture
  const past = useRef<DrawingDoc[]>([]);
  const future = useRef<DrawingDoc[]>([]);
  const [current, setCurrent] = useState<{ pg: string; s: Stroke } | null>(null);
  const [tool, setToolState] = useState<Tool>("pen");
  const [prefs, setPrefsState] = useState<Prefs>(readPrefs);
  const [selected, setSelected] = useState<Selection>(null);
  const [busy, setBusy] = useState(false);
  const [curPage, setCurPage] = useState(initial.pages[0].id);
  const [paperPanel, setPaperPanel] = useState<Scope | null>(null);
  const [maker, setMaker] = useState<{ paper?: Paper } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [stylus, setStylus] = useState(false);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const svgs = useRef(new Map<string, SVGSVGElement>());
  const pageEls = useRef(new Map<string, HTMLDivElement>());
  const scroller = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const editing = useRef<{ item: DrawText } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const { custom, defaultId } = usePapers();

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
    finishText();
    save();
    onClose();
  };

  // ----- paper -----
  const drawingPaper = shown.paper || defaultId;
  const paperOf = (page: DrawPage) => paperById(page.paper || drawingPaper, custom);
  const allPapers = [...BUILT_IN_PAPERS, ...custom];
  const pageIndex = Math.max(0, shown.pages.findIndex((p) => p.id === curPage));
  const page = shown.pages[pageIndex];
  const chosenFor = (scope: Scope) => (scope === "page" ? page.paper || drawingPaper : scope === "drawing" ? drawingPaper : defaultId);
  const applyPaper = (p: Paper, scope: Scope) => {
    const d = doc.current;
    const plain = d.pages.map((pg) => {
      const rest = { ...pg };
      delete rest.paper;
      return rest;
    });
    if (scope === "page") commit({ ...d, pages: d.pages.map((pg) => (pg.id === page.id ? { ...pg, paper: p.id } : pg)) });
    else if (scope === "drawing") commit({ ...d, paper: p.id, pages: plain });
    else {
      setDefaultPaper(p.id);
      if (d.paper || d.pages.some((pg) => pg.paper)) commit({ ...d, paper: "", pages: plain });
    }
  };

  // ----- pages -----
  const addPage = (after: number) => {
    const d = doc.current;
    const prev = d.pages[after];
    const np: DrawPage = { id: newPageId(), ...(prev?.paper ? { paper: prev.paper } : {}) };
    commit({ ...d, pages: [...d.pages.slice(0, after + 1), np, ...d.pages.slice(after + 1)] });
    setCurPage(np.id);
    setScrollTo(np.id);
  };
  const deletePage = (id: string) => {
    const d = doc.current;
    if (d.pages.length < 2) return;
    const n = d.pages.findIndex((p) => p.id === id) + 1;
    if (!isEmpty(itemsOn(d, id)) && !confirm(`Delete page ${n} and what's on it? (You can undo it.)`)) return;
    setSelected(null);
    commit({
      ...d,
      pages: d.pages.filter((p) => p.id !== id),
      strokes: d.strokes.filter((s) => s.pg !== id),
      images: d.images.filter((m) => m.pg !== id),
      texts: d.texts.filter((t) => t.pg !== id),
    });
  };
  useLayoutEffect(() => {
    if (!scrollTo) return;
    pageEls.current.get(scrollTo)?.scrollIntoView({ block: "start", behavior: "smooth" });
    setScrollTo(null);
  }, [scrollTo]);
  // The page in the middle of the window is the one "this page" means.
  const onScroll = () => {
    const box = scroller.current?.getBoundingClientRect();
    if (!box) return;
    const mid = box.top + box.height / 2;
    let best = curPage;
    let bestD = Infinity;
    for (const [id, el] of pageEls.current) {
      const r = el.getBoundingClientRect();
      const d = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0;
      if (d < bestD) [best, bestD] = [id, d];
    }
    if (best !== curPage) setCurPage(best);
  };

  // ----- where things are -----
  const svgOf = (pg: string) => svgs.current.get(pg);
  const unitsPerPx = (pg: string) => WIDTH / (svgOf(pg)?.getBoundingClientRect().width || WIDTH);
  const point = (e: { clientX: number; clientY: number }, pg: string) => {
    const m = svgOf(pg)!.getScreenCTM()!.inverse();
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10] as const;
  };
  /** The middle of what's on screen of a page, in page units. */
  const visibleMiddle = (pg: string) => {
    const r = svgOf(pg)?.getBoundingClientRect();
    const box = scroller.current?.getBoundingClientRect();
    if (!r || !box) return 100;
    return clamp(((box.top + box.height / 2 - r.top) * WIDTH) / r.width, 0, PAGE_H);
  };

  // ----- typing -----
  const placeTypingBox = (t: DrawText) => {
    const el = ta.current;
    const svg = svgOf(t.pg);
    const sheet = el?.parentElement;
    if (!el || !svg || !sheet) return;
    // (The typing box is in the pages' column, so it scrolls with them.)
    const r = svg.getBoundingClientRect();
    const box = sheet.getBoundingClientRect();
    const k = r.width / WIDTH;
    const paper = paperOf(shown.pages.find((p) => p.id === t.pg) ?? page);
    const color = colorOf(t.c);
    Object.assign(el.style, {
      left: `${r.left - box.left + t.x * k}px`,
      top: `${r.top - box.top + t.y * k}px`,
      width: `${t.w * k}px`,
      fontSize: `${t.s * k}px`,
      lineHeight: `${lineHeight(t) * k}px`,
      color: color === "currentColor" ? inkFor(paper.bg) || "" : color,
    });
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };
  /** On lined or grid paper, typed text goes on the lines (see fitToPaper). */
  const fitOn = (pg: string, s: number, y: number) => {
    const paper = paperOf(shown.pages.find((p) => p.id === pg) ?? page);
    return fitToPaper(paper, s, y, paper.pattern === "grid" ? gridOffset(paper).y : paper.top);
  };
  /** Starts typing at (x, y) on a page, or in the text there. (Called right in the tap, so phones and tablets show their keyboard.) */
  const beginText = (pg: string, x: number, y: number) => {
    const el = ta.current;
    if (!el || readOnly) return;
    const hit = textAt(itemsOn(doc.current, pg).texts, x, y);
    const s = prefs.text.size;
    const left = clamp(x - 2, 6, WIDTH - 130);
    const fit = fitOn(pg, s, y);
    const item: DrawText = hit ?? {
      id: crypto.randomUUID().slice(0, 8),
      pg,
      x: left,
      y: clamp(fit.y, 4, PAGE_H - lineHeight({ s, l: fit.l }) - 4),
      w: clamp(WIDTH - left - 20, 120, 560),
      h: lineHeight({ s, l: fit.l }),
      text: "",
      c: prefs.text.color,
      s,
      ...(fit.l ? { l: fit.l } : {}),
    };
    editing.current = { item: { ...item } };
    el.value = item.text;
    el.classList.add("on");
    placeTypingBox(item);
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    setEditingId(item.id);
    setSelected(null);
  };
  /** Done typing: the text goes on the page (an empty one goes away). */
  const finishText = () => {
    const ed = editing.current;
    if (!ed) return;
    editing.current = null;
    setEditingId(null);
    const el = ta.current;
    const text = (el?.value ?? ed.item.text).replace(/\s+$/, "");
    if (el) {
      el.classList.remove("on");
      if (document.activeElement === el) el.blur();
    }
    const d = doc.current;
    const others = d.texts;
    const had = others.some((t) => t.id === ed.item.id);
    const next = withHeight({ ...ed.item, text });
    const texts = !text.trim()
      ? others.filter((t) => t.id !== next.id)
      : had
        ? others.map((t) => (t.id === next.id ? next : t))
        : [...others, next];
    const before = others.find((t) => t.id === next.id);
    if (texts.length !== others.length || (before && JSON.stringify(before) !== JSON.stringify(next))) commit({ ...d, texts });
    if (text.trim()) setSelected({ kind: "text", id: next.id });
  };
  /** Color or size for the text being typed or selected. */
  const styleText = (patch: Partial<Pick<DrawText, "c" | "s">>) => {
    // A new size: still on the lines if the letters fit between them.
    const restyle = (t: DrawText): DrawText => {
      if (patch.s === undefined) return { ...t, ...patch };
      const next: DrawText = { ...t, ...patch };
      delete next.l;
      const l = fitOn(t.pg, patch.s, t.y).l;
      return l ? { ...next, l } : next;
    };
    if (editing.current) {
      editing.current.item = restyle(editing.current.item);
      placeTypingBox(editing.current.item);
    } else if (selected?.kind === "text") {
      const d = doc.current;
      commit({ ...d, texts: d.texts.map((t) => (t.id === selected.id ? withHeight(restyle(t)) : t)) });
    }
  };
  const setTool = (t: Tool) => {
    if (t !== "text") finishText();
    setToolState(t);
  };

  // ----- pictures -----
  const addPictures = async (files: File[], pg = curPage, at?: number) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length || readOnly) return;
    setBusy(true);
    try {
      let next = doc.current;
      let y = at ?? Math.max(20, visibleMiddle(pg) - 150);
      let last = "";
      for (const f of images) {
        const ext = f.name.includes(".") ? f.name.split(".").pop()! : (f.type.split("/")[1] ?? "png");
        const url = await notebook().putFile(f, ext);
        const spot = placeImage(await naturalSize(f), y);
        last = crypto.randomUUID();
        next = { ...next, images: [...next.images, { id: last, url, pg, ...spot }] };
        y = spot.y + spot.h + 24;
      }
      commit(next);
      setTool("select");
      setSelected({ kind: "image", id: last });
    } catch {
      alert("Couldn't add that picture. Check there's space on your computer and try again.");
    } finally {
      setBusy(false);
    }
  };

  const removeSelected = () => {
    if (!selected) return;
    const d = doc.current;
    commit(
      selected.kind === "image"
        ? { ...d, images: d.images.filter((m) => m.id !== selected.id) }
        : { ...d, texts: d.texts.filter((t) => t.id !== selected.id) },
    );
    setSelected(null);
  };

  // ----- keys, pasting, closing -----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (maker) return; // the paper maker has the keys
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea");
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (editing.current) finishText();
        else if (paperPanel) setPaperPanel(null);
        else if (selected) setSelected(null);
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
        removeSelected();
      } else if (!mod && !e.altKey) {
        const t = ({ p: "pen", h: "highlighter", e: "eraser", v: "select", t: "text" } as Record<string, Tool>)[e.key.toLowerCase()];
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
  const settings = tool === "highlighter" ? prefs.highlighter : tool === "text" ? prefs.text : prefs.pen;
  const eraseAt = (pg: string, x: number, y: number) => {
    const r = prefs.eraser.size;
    const cur = live.current;
    const strokes = cur.strokes.filter((s) => s.pg !== pg || !touches(s, x, y, r));
    if (strokes.length !== cur.strokes.length) show({ ...cur, strokes });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>, pg: string) => {
    if (readOnly || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (e.pointerType === "pen" && !stylus) setStylus(true);
    // With a stylus, fingers scroll the pages.
    if (e.pointerType === "touch" && stylus) return;
    e.preventDefault();
    finishText();
    setPaperPanel(null);
    if (pg !== curPage) setCurPage(pg);
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = point(e, pg);
    if (tool === "text") {
      gesture.current = { kind: "tap", pg, x, y, sx: e.clientX, sy: e.clientY };
      return;
    }
    if (tool === "select") {
      const items = itemsOn(shown, pg);
      const sel = selected?.kind === "image" ? items.images.find((m) => m.id === selected.id) : undefined;
      const handle = 12 * unitsPerPx(pg);
      if (sel && Math.abs(x - (sel.x + sel.w)) <= handle && Math.abs(y - (sel.y + sel.h)) <= handle) {
        gesture.current = { kind: "resize", pg, id: sel.id, x: sel.x, y: sel.y, ratio: sel.h / sel.w };
        return;
      }
      const text = textAt(items.texts, x, y);
      const img = text ? null : imageAt(items.images, x, y);
      const hit = text ?? img;
      setSelected(hit ? { kind: text ? "text" : "image", id: hit.id } : null);
      if (hit) gesture.current = { kind: "move", pg, what: text ? "text" : "image", id: hit.id, dx: x - hit.x, dy: y - hit.y };
      return;
    }
    setSelected(null);
    if (tool === "eraser") {
      gesture.current = { kind: "erase", pg };
      eraseAt(pg, x, y);
      return;
    }
    gesture.current = { kind: "draw", pg };
    rememberColor(settings.color);
    const pressure = e.pointerType === "pen" ? [Math.round(e.pressure * 100) / 100] : undefined;
    setCurrent({
      pg,
      s: {
        c: settings.color,
        w: settings.size,
        ...(tool === "highlighter" ? { h: 1 as const } : {}),
        p: [x, y],
        ...(pressure ? { r: pressure } : {}),
        pg,
      },
    });
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g || g.kind === "tap") return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const all = events.length ? events : [e.nativeEvent];
    if (g.kind === "draw") {
      const pts: number[] = [];
      const pr: number[] = [];
      for (const ev of all) {
        const [x, y] = point(ev, g.pg);
        pts.push(x, y);
        pr.push(Math.round(ev.pressure * 100) / 100);
      }
      setCurrent((c) => (c ? { ...c, s: { ...c.s, p: [...c.s.p, ...pts], ...(c.s.r ? { r: [...c.s.r, ...pr] } : {}) } } : c));
    } else if (g.kind === "erase") {
      for (const ev of all) eraseAt(g.pg, ...point(ev, g.pg));
    } else {
      const [x, y] = point(e, g.pg);
      const cur = live.current;
      if (g.kind === "move" && g.what === "text") {
        show({ ...cur, texts: cur.texts.map((t) => (t.id === g.id ? { ...t, x: Math.round(x - g.dx), y: Math.round(y - g.dy) } : t)) });
        return;
      }
      const images = cur.images.map((m) => {
        if (m.id !== g.id) return m;
        if (g.kind === "move") return { ...m, x: Math.round(x - g.dx), y: Math.round(y - g.dy) };
        const w = Math.max(30, Math.round(x - g.x));
        return { ...m, w, h: Math.round(w * g.ratio) };
      });
      show({ ...cur, images });
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === "tap") {
      if (e.type === "pointerup" && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 10) beginText(g.pg, g.x, g.y);
      return;
    }
    if (g.kind === "draw") {
      if (!current) return;
      const stroke = current.s;
      setCurrent(null);
      commit({ ...doc.current, strokes: [...doc.current.strokes, stroke] });
      return;
    }
    // Erasing, moving and resizing were shown as they happened; now they count as one step.
    commit(live.current);
  };

  const pickColor = (color: string) => {
    if (tool === "text") {
      setPrefs({ ...prefs, text: { ...prefs.text, color } });
      styleText({ c: color });
      return;
    }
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
  const sizeKey = tool === "highlighter" ? "highlighter" : tool === "eraser" ? "eraser" : tool === "text" ? "text" : "pen";
  const setSize = (size: number) => {
    setPrefs({ ...prefs, [sizeKey]: { ...prefs[sizeKey], size } });
    if (tool === "text") styleText({ s: size });
  };

  const size = tool === "eraser" ? prefs.eraser.size : settings.size;
  const swatches = tool === "highlighter" ? HIGHLIGHT_SWATCHES : PEN_SWATCHES;
  const colorNow = "color" in settings ? settings.color : "ink";
  const shownSwatches = [...swatches, ...prefs.recent.filter((c) => !swatches.includes(c))];
  /** A color that isn't one of the buttons (picked with the color picker or typed). */
  const ownColor = isHexColor(colorNow) && !shownSwatches.includes(colorNow);
  const selText = selected?.kind === "text" ? shown.texts.find((t) => t.id === selected.id) : undefined;
  const selImage = selected?.kind === "image" ? shown.images.find((m) => m.id === selected.id) : undefined;

  return createPortal(
    <div className="dw-backdrop" role="dialog" aria-label="Drawing">
      <div
        className="dw-bar"
        ref={bar}
        // While typing, the color and size buttons mustn't take the typing away.
        onPointerDown={(e) => editing.current && !(e.target as Element).closest("input") && e.preventDefault()}
        onMouseDown={(e) => editing.current && !(e.target as Element).closest("input") && e.preventDefault()}
      >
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
              <ToolButton on={tool === "text"} title="Text (T): click where to type" onClick={() => setTool("text")}>
                <Type size={17} />
              </ToolButton>
              <ToolButton on={tool === "select"} title="Select, move and remove text and pictures (V)" onClick={() => setTool("select")}>
                <MousePointer2 size={17} />
              </ToolButton>
              <ToolButton on={false} title="Add a picture (or paste, or drop one on a page)" onClick={() => fileInput.current?.click()}>
                <ImagePlus size={17} />
              </ToolButton>
            </span>

            {(tool === "pen" || tool === "highlighter" || tool === "text") && (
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
              <span className="dw-group dw-size" title={tool === "text" ? "Letter size" : "Size"}>
                {tool === "text" ? (
                  <Type size={14} className="dw-size-icon" />
                ) : (
                  <span
                    className="dw-size-dot"
                    style={{
                      width: Math.max(3, Math.min(26, size * (tool === "highlighter" ? 1.2 : tool === "eraser" ? 1 : 1.6))),
                      height: Math.max(3, Math.min(26, size * (tool === "highlighter" ? 1.2 : tool === "eraser" ? 1 : 1.6))),
                      background: tool === "eraser" ? "transparent" : colorOf(colorNow),
                      opacity: tool === "highlighter" ? 0.6 : 1,
                    }}
                  />
                )}
                <input
                  type="range"
                  min={SIZE_RANGE[sizeKey][0]}
                  max={SIZE_RANGE[sizeKey][1]}
                  value={size}
                  onChange={(e) => setSize(Number(e.target.value))}
                  aria-label={tool === "text" ? "Letter size" : "Size"}
                />
                <span className="dw-size-num">{size}</span>
              </span>
            )}

            {tool === "select" && (
              <span className="dw-group">
                {selText || selImage ? (
                  <button className="dw-text-btn" onClick={removeSelected}>
                    <Trash2 size={14} /> {selText ? "Remove text" : "Remove picture"}
                  </button>
                ) : (
                  <span className="dw-note">Click text or a picture to move it; drag a picture's corner to resize it.</span>
                )}
              </span>
            )}

            <span className="spacer" />
            {busy && <span className="dw-note">Adding…</span>}
            <span className="dw-group">
              <button
                className={`dw-text-btn dw-paper-btn ${paperPanel ? "on" : ""}`}
                onClick={() => setPaperPanel(paperPanel ? null : "drawing")}
                title="Paper: lines, grid, dots… for this page, this drawing or all drawings"
              >
                <NotebookText size={15} /> Paper
              </button>
            </span>
            <span className="dw-group">
              <ToolButton on={false} title="Undo (⌘Z)" disabled={!past.current.length} onClick={undo}>
                <Undo2 size={17} />
              </ToolButton>
              <ToolButton on={false} title="Redo (⇧⌘Z)" disabled={!future.current.length} onClick={redo}>
                <Redo2 size={17} />
              </ToolButton>
              <ToolButton
                on={false}
                title={`Clear page ${pageIndex + 1}`}
                disabled={isEmpty(itemsOn(shown, page.id))}
                onClick={() => {
                  if (!confirm(`Clear page ${pageIndex + 1}? (You can undo it.)`)) return;
                  const d = doc.current;
                  setSelected(null);
                  commit({
                    ...d,
                    strokes: d.strokes.filter((s) => s.pg !== page.id),
                    images: d.images.filter((m) => m.pg !== page.id),
                    texts: d.texts.filter((t) => t.pg !== page.id),
                  });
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

      {paperPanel && !readOnly && (
        <div className="popover dw-paper-panel" role="dialog" aria-label="Paper" style={{ top: (bar.current?.offsetHeight ?? 50) + 6 }}>
          <div className="segmented">
            {(
              [
                ["page", `Page ${pageIndex + 1}`],
                ["drawing", "This drawing"],
                ["all", "All drawings"],
              ] as [Scope, string][]
            ).map(([s, label]) => (
              <button key={s} className={paperPanel === s ? "active" : ""} onClick={() => setPaperPanel(s)}>
                {label}
              </button>
            ))}
          </div>
          <p className="dw-paper-hint">
            {paperPanel === "page"
              ? `Only page ${pageIndex + 1}.`
              : paperPanel === "drawing"
                ? "Every page of this drawing, and pages you add to it."
                : "Every drawing that hasn't picked its own paper, and new drawings."}
          </p>
          <PaperGrid
            papers={allPapers}
            chosen={chosenFor(paperPanel)}
            onPick={(p) => applyPaper(p, paperPanel)}
            onEdit={(p) => setMaker({ paper: p })}
            onNew={() => setMaker({})}
          />
        </div>
      )}

      <div
        className="dw-scroll"
        ref={scroller}
        onScroll={onScroll}
        onDragOver={(e) => {
          if (!readOnly && e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          if (readOnly || !e.dataTransfer.files.length) return;
          e.preventDefault();
          const pg = (e.target as Element).closest<HTMLElement>(".dw-page")?.dataset.pg ?? curPage;
          void addPictures([...e.dataTransfer.files], pg, svgOf(pg) ? point(e, pg)[1] - 100 : undefined);
        }}
      >
        <div className="dw-sheet">
          {shown.pages.map((pg, i) => {
            const paper = paperOf(pg);
            const items = itemsOn(shown, pg.id);
            const upx = unitsPerPx(pg.id);
            const selImg = selImage?.pg === pg.id ? selImage : undefined;
            const selTxt = selText?.pg === pg.id ? selText : undefined;
            return (
              <div
                key={pg.id}
                className={`dw-page ${pg.id === curPage && shown.pages.length > 1 ? "current" : ""}`}
                data-pg={pg.id}
                ref={(el) => {
                  if (el) pageEls.current.set(pg.id, el);
                  else pageEls.current.delete(pg.id);
                }}
              >
                <svg
                  ref={(el) => {
                    if (el) svgs.current.set(pg.id, el);
                    else svgs.current.delete(pg.id);
                  }}
                  className={`dw-canvas tool-${tool} ${readOnly ? "read-only" : ""} ${stylus ? "stylus" : ""}`}
                  viewBox={`0 0 ${WIDTH} ${PAGE_H}`}
                  style={{ color: inkFor(paper.bg) || undefined }}
                  onPointerDown={(e) => onPointerDown(e, pg.id)}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  // Pictures shouldn't start the browser's own drag-and-drop (it would stop moving and drawing).
                  onDragStart={(e) => e.preventDefault()}
                >
                  <PaperLayer paper={paper} />
                  <DrawingLayers doc={items} current={current?.pg === pg.id ? current.s : null} hideText={editingId} />
                  {selImg && tool === "select" && (
                    <g className="dw-selection">
                      <rect x={selImg.x} y={selImg.y} width={selImg.w} height={selImg.h} fill="none" strokeWidth={1.5 * upx} strokeDasharray={`${5 * upx} ${4 * upx}`} />
                      <circle cx={selImg.x + selImg.w} cy={selImg.y + selImg.h} r={7 * upx} strokeWidth={1.5 * upx} />
                    </g>
                  )}
                  {selTxt && selTxt.id !== editingId && (tool === "select" || tool === "text") && (
                    <g className="dw-selection">
                      <rect
                        x={selTxt.x - 4}
                        y={selTxt.y - 4}
                        width={selTxt.w + 8}
                        height={selTxt.h + 8}
                        fill="none"
                        strokeWidth={1.5 * upx}
                        strokeDasharray={`${5 * upx} ${4 * upx}`}
                      />
                    </g>
                  )}
                </svg>
                <div className="dw-page-foot">
                  <span className="dw-page-no">
                    Page {i + 1} of {shown.pages.length}
                  </span>
                  {!readOnly && (
                    <span className="dw-page-actions">
                      <button
                        className="dw-mini"
                        onClick={() => {
                          setCurPage(pg.id);
                          setPaperPanel("page");
                        }}
                        title={`Paper for page ${i + 1}`}
                      >
                        <NotebookText size={13} /> {paper.name}
                      </button>
                      <button className="dw-mini" onClick={() => addPage(i)} title="Add a page after this one">
                        <Plus size={13} /> Page
                      </button>
                      <button
                        className="dw-mini danger"
                        onClick={() => deletePage(pg.id)}
                        disabled={shown.pages.length < 2}
                        title={shown.pages.length < 2 ? "A drawing keeps at least one page" : `Delete page ${i + 1}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          {!readOnly && (
            <button className="dw-add-page" onClick={() => addPage(shown.pages.length - 1)}>
              <Plus size={15} /> Add page
            </button>
          )}
          <textarea
            ref={ta}
            className="dw-type"
            rows={1}
            spellCheck
            aria-label="Type on the page"
            onInput={(e) => {
              const ed = editing.current;
              if (!ed) return;
              ed.item.text = e.currentTarget.value;
              e.currentTarget.style.height = "auto";
              e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
            }}
            onBlur={finishText}
          />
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
      {maker && (
        <PaperMaker
          initial={maker.paper}
          onClose={() => setMaker(null)}
          onSave={(p) => {
            const isNew = !maker.paper;
            savePaper(p);
            setMaker(null);
            if (isNew) applyPaper(p, paperPanel ?? "drawing");
          }}
          onDelete={
            maker.paper
              ? () => {
                  deletePaper(maker.paper!.id);
                  setMaker(null);
                }
              : undefined
          }
        />
      )}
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
