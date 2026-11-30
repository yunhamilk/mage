// Drawings: pen strokes and pictures on a sheet 700 units wide (so they scale with the page).
// Everything is saved in the drawing block itself: strokes and pictures as JSON, pictures' files in
// the notebook's uploads folder (so backups and sync include them).
import { getStroke } from "perfect-freehand";

export const WIDTH = 700;

/** One pen stroke. Points are [x, y, x, y, …]; `r` is the pen's pressure at each point, when it had one. */
export interface Stroke {
  /** A color name ("ink" = black in light mode, white in dark) or "#rrggbb". */
  c: string;
  w: number; // size
  h?: 1; // highlighter (see-through)
  p: number[];
  r?: number[];
}

/** A picture placed on the sheet. */
export interface DrawImage {
  id: string;
  url: string; // notebook://uploads/… (or a web address)
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DrawingDoc {
  strokes: Stroke[];
  images: DrawImage[];
  height: number;
}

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

/** The area with something on it (for the small preview box), or null for an empty drawing. */
export function contentBounds(doc: Pick<DrawingDoc, "strokes" | "images">): { x: number; y: number; w: number; h: number } | null {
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
  for (const m of doc.images) {
    x0 = Math.min(x0, m.x);
    y0 = Math.min(y0, m.y);
    x1 = Math.max(x1, m.x + m.w);
    y1 = Math.max(y1, m.y + m.h);
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

/** Where a new picture goes: as wide as it can be up to `max`, centred, at `y`. */
export function placeImage(natural: { w: number; h: number }, y: number, max = 420): Omit<DrawImage, "id" | "url"> {
  const w = Math.min(max, WIDTH - 40, natural.w || max);
  const h = natural.w ? (w * natural.h) / natural.w : w;
  return { x: Math.round((WIDTH - w) / 2), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}
