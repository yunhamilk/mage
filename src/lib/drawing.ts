// Drawings: pages (like a notebook's, each with its paper: lines, a grid…) with pen strokes, pictures
// and typed text on them. Pages are 700 × 990 units (so they scale with the screen).
// Everything is saved in the drawing block itself, as JSON; pictures' files go in the notebook's
// uploads folder (so backups and sync include them).
import { getStroke } from "perfect-freehand";
import { PAGE_H, PAGE_W } from "./paper.ts";

export { PAGE_H } from "./paper.ts";
export const WIDTH = PAGE_W;

/** One pen stroke. Points are [x, y, x, y, …]; `r` is the pen's pressure at each point, when it had one. */
export interface Stroke {
  /** A color name ("ink" = black in light mode, white in dark) or "#rrggbb". */
  c: string;
  w: number; // size
  h?: 1; // highlighter (see-through)
  p: number[];
  r?: number[];
  /** The page it's on. */
  pg?: string;
}

/** A picture placed on a page. */
export interface DrawImage {
  id: string;
  url: string; // notebook://uploads/… (or a web address)
  x: number;
  y: number;
  w: number;
  h: number;
  pg?: string;
}

/** Typed text on a page: a box `w` wide at (x, y), `h` tall as last typed. */
export interface DrawText {
  id: string;
  pg: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  /** Color, as for strokes. */
  c: string;
  /** Letter size, in page units. */
  s: number;
  /** Line height, in page units (on lined paper, the lines' spacing); else s × TEXT_LINE. */
  l?: number;
}

export interface DrawPage {
  id: string;
  /** This page's own paper (else the drawing's). */
  paper?: string;
}

export interface DrawingDoc {
  pages: DrawPage[];
  strokes: Stroke[];
  images: DrawImage[];
  texts: DrawText[];
  /** The drawing's paper, for its pages without their own; "" = the paper for all drawings. */
  paper: string;
}

/** What's on one page. */
export type PageItems = Pick<DrawingDoc, "strokes" | "images" | "texts">;

export const NAMED_COLORS: Record<string, string> = {
  ink: "currentColor",
  red: "#e03e3e",
  orange: "#d9730d",
  green: "#0f7b6c",
  blue: "#2383e2",
  purple: "#9065b0",
};

export const isHexColor = (c: string) => /^#[0-9a-f]{6}$/i.test(c);

/** The color to paint a stroke with. */
export function colorOf(c: string): string {
  if (isHexColor(c)) return c;
  return NAMED_COLORS[c] ?? "currentColor";
}

export function parseStrokes(json: string): Stroke[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v)
      ? (v.filter((s) => s && typeof s === "object" && Array.isArray((s as Stroke).p)) as Stroke[])
      : [];
  } catch {
    return [];
  }
}

export function parseImages(json: string): DrawImage[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v)
      ? (v.filter(
          (i) => i && typeof i === "object" && typeof (i as DrawImage).url === "string" && Number.isFinite((i as DrawImage).w),
        ) as DrawImage[])
      : [];
  } catch {
    return [];
  }
}

/** The outline of a stroke as an SVG path (perfect-freehand makes it look like ink). */
export function strokePath(s: Stroke): string {
  const pts: number[][] = [];
  for (let i = 0; i < s.p.length; i += 2) pts.push(s.r ? [s.p[i], s.p[i + 1], s.r[i / 2] ?? 0.5] : [s.p[i], s.p[i + 1]]);
  const outline = getStroke(pts, {
    size: s.h ? s.w * 4 : s.w * 2,
    thinning: s.h ? 0 : 0.55,
    smoothing: 0.5,
    streamline: 0.45,
    simulatePressure: !s.h && !s.r,
  });
  if (!outline.length) return "";
  const d = outline.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0.toFixed(1), y0.toFixed(1), ((x0 + x1) / 2).toFixed(1), ((y0 + y1) / 2).toFixed(1));
      return acc;
    },
    ["M", ...outline[0].map((n) => n.toFixed(1)), "Q"],
  );
  return d.join(" ") + " Z";
}

export function parseTexts(json: string): DrawText[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v)
      ? (v.filter(
          (t) => t && typeof t === "object" && typeof (t as DrawText).text === "string" && Number.isFinite((t as DrawText).x) && Number.isFinite((t as DrawText).s),
        ) as DrawText[])
      : [];
  } catch {
    return [];
  }
}

export function parsePages(json: string): DrawPage[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? (v.filter((p) => p && typeof p === "object" && typeof (p as DrawPage).id === "string") as DrawPage[]) : [];
  } catch {
    return [];
  }
}

export const newPageId = () => crypto.randomUUID().slice(0, 8);

/** The drawing block's props, as saved. */
export interface DrawingProps {
  strokes: string;
  images: string;
  texts?: string;
  pages?: string;
  paper?: string;
}

/**
 * A drawing from its block's props. Drawings from before pages were one long sheet: it's cut into
 * pages (each stroke and picture goes on the page where it starts).
 */
export function readDrawing(props: DrawingProps): DrawingDoc {
  let strokes = parseStrokes(props.strokes);
  let images = parseImages(props.images);
  const texts = parseTexts(props.texts ?? "[]");
  let pages = parsePages(props.pages ?? "[]");
  if (!pages.length) {
    const pageOf = (y: number) => Math.max(0, Math.floor((Number.isFinite(y) ? y : 0) / PAGE_H));
    const count = Math.max(1, ...strokes.map((s) => pageOf(s.p[1]) + 1), ...images.map((m) => pageOf(m.y) + 1));
    pages = Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}` }));
    strokes = strokes.map((s) => {
      const i = pageOf(s.p[1]);
      return { ...s, pg: pages[i].id, p: s.p.map((v, j) => (j % 2 ? v - i * PAGE_H : v)) };
    });
    images = images.map((m) => {
      const i = pageOf(m.y);
      return { ...m, pg: pages[i].id, y: m.y - i * PAGE_H };
    });
  }
  // Anything not on a page (or on one that's gone) goes on the first.
  const ids = new Set(pages.map((p) => p.id));
  const first = pages[0].id;
  const onPage = <T extends { pg?: string }>(x: T): T => (x.pg && ids.has(x.pg) ? x : { ...x, pg: first });
  return {
    pages,
    strokes: strokes.map(onPage),
    images: images.map(onPage),
    texts: texts.map(onPage),
    paper: typeof props.paper === "string" ? props.paper : "",
  };
}

/** A drawing as its block's props. */
export function writeDrawing(doc: DrawingDoc): Required<DrawingProps> {
  return {
    strokes: JSON.stringify(doc.strokes),
    images: JSON.stringify(doc.images),
    texts: JSON.stringify(doc.texts),
    pages: JSON.stringify(doc.pages),
    paper: doc.paper,
  };
}

/** What's on one page. */
export function itemsOn(doc: PageItems, pg: string): PageItems {
  return {
    strokes: doc.strokes.filter((s) => s.pg === pg),
    images: doc.images.filter((m) => m.pg === pg),
    texts: doc.texts.filter((t) => t.pg === pg),
  };
}

/** Whether a drawing has anything on it. */
export const isEmpty = (doc: PageItems) => !doc.strokes.length && !doc.images.length && !doc.texts.some((t) => t.text.trim());

/** Does any point of the stroke come within `r` of (x, y)? (The eraser.) */
export function touches(s: Stroke, x: number, y: number, r: number): boolean {
  for (let i = 0; i < s.p.length; i += 2) if (Math.hypot(s.p[i] - x, s.p[i + 1] - y) <= r + s.w) return true;
  return false;
}

/** The picture under (x, y), topmost first. */
export function imageAt(images: DrawImage[], x: number, y: number): DrawImage | null {
  for (let i = images.length - 1; i >= 0; i--) {
    const m = images[i];
    if (x >= m.x && x <= m.x + m.w && y >= m.y && y <= m.y + m.h) return m;
  }
  return null;
}

/** The text box under (x, y), topmost first. */
export function textAt(texts: DrawText[], x: number, y: number): DrawText | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i];
    if (x >= t.x - 4 && x <= t.x + t.w + 4 && y >= t.y - 4 && y <= t.y + Math.max(t.h, t.l ?? t.s * 1.3) + 4) return t;
  }
  return null;
}

/** The area with something on it (for previews), or null for an empty page. */
export function contentBounds(doc: Pick<DrawingDoc, "strokes" | "images"> & { texts?: DrawText[] }): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of doc.strokes) {
    const pad = s.h ? s.w * 2 : s.w;
    for (let i = 0; i < s.p.length; i += 2) {
      x0 = Math.min(x0, s.p[i] - pad);
      x1 = Math.max(x1, s.p[i] + pad);
      y0 = Math.min(y0, s.p[i + 1] - pad);
      y1 = Math.max(y1, s.p[i + 1] + pad);
    }
  }
  for (const m of [...doc.images, ...(doc.texts ?? []).filter((t) => t.text.trim())]) {
    x0 = Math.min(x0, m.x);
    y0 = Math.min(y0, m.y);
    x1 = Math.max(x1, m.x + m.w);
    y1 = Math.max(y1, m.y + m.h);
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

/** Where a new picture goes on a page: as big as it can be up to `max` wide (and the page tall), centred, at `y`. */
export function placeImage(natural: { w: number; h: number }, y: number, max = 420): Omit<DrawImage, "id" | "url" | "pg"> {
  let w = Math.min(max, WIDTH - 40, natural.w || max);
  let h = natural.w ? (w * natural.h) / natural.w : w;
  if (h > PAGE_H - 40) [w, h] = [(w * (PAGE_H - 40)) / h, PAGE_H - 40];
  const top = Math.max(20, Math.min(y, PAGE_H - 20 - h));
  return { x: Math.round((WIDTH - w) / 2), y: Math.round(top), w: Math.round(w), h: Math.round(h) };
}

/** Line height of typed text, times its letter size. */
export const TEXT_LINE = 1.3;
/** Typed text's line height. */
export const lineHeight = (t: Pick<DrawText, "s" | "l">) => t.l ?? t.s * TEXT_LINE;
/** Where line `i` of typed text sits (its baseline), from the top of the text. */
export const baseline = (t: Pick<DrawText, "s" | "l">, i: number) => lineHeight(t) * (i + 0.5) + t.s * 0.34;

/**
 * On lined or grid paper, typed text goes on the lines: its line height is their spacing (when the
 * letters fit), and a new text's top snaps to a line. Returns the line height and the top for a tap at y.
 */
export function fitToPaper(
  paper: { pattern: string; spacing: number; top: number },
  s: number,
  y: number,
  offsetY = paper.top,
): { l?: number; y: number } {
  const ruled = paper.pattern === "lines" || paper.pattern === "grid";
  if (!ruled || paper.spacing < s * 1.05 || paper.spacing > s * 2.4) return { y: y - s * 0.65 };
  const band = Math.floor((y - offsetY) / paper.spacing);
  return { l: paper.spacing, y: band >= 0 ? offsetY + band * paper.spacing : y - paper.spacing / 2 };
}

/** Typed text broken into lines that fit `width` (`measure` says how wide a piece of text is). */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(?<= )/)) {
      if (line && measure(line + word.trimEnd()) > width) {
        out.push(line.trimEnd());
        line = "";
      }
      line += word;
      // A word longer than the whole line is broken where it has to be.
      while (measure(line.trimEnd()) > width && line.trimEnd().length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && measure(line.slice(0, cut)) > width) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}
