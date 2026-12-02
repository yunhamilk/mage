// Paper for drawings: what's printed on each page (lines, a grid, dots…), like a notebook's paper.
// There are built-in papers, and your own made in the paper maker (components/PaperMaker.tsx), which
// are saved in the notebook so they sync. A drawing's pages are 700 × 990 units, the shape of A4.

export const PAGE_W = 700;
export const PAGE_H = 990;

export type Pattern = "none" | "lines" | "grid" | "dots";

export interface Paper {
  id: string;
  name: string;
  pattern: Pattern;
  /** Distance between lines (or dots), in page units. */
  spacing: number;
  /** Line or dot color, "#rrggbb". */
  color: string;
  /** Line thickness (or dot size), in page units. */
  weight: number;
  /** The page's color, "#rrggbb"; "" = plain (white, or dark in dark mode). */
  bg: string;
  /** Space at the top before the lines start (for a title or date), in page units. */
  top: number;
  /** A line down the left side this far in (0 = none). */
  margin: number;
  marginColor: string;
  /** A picture printed on every page (a planner page, say): notebook://uploads/… */
  image?: string;
}

const LINE = "#8fb0d8";
const base = { color: LINE, weight: 1, bg: "", top: 0, margin: 0, marginColor: "#e88a8a" };

export const BUILT_IN_PAPERS: Paper[] = [
  { ...base, id: "blank", name: "Blank", pattern: "none", spacing: 28 },
  { ...base, id: "lined", name: "Lined", pattern: "lines", spacing: 28, top: 84 },
  { ...base, id: "narrow", name: "Lined, narrow", pattern: "lines", spacing: 21, top: 84 },
  { ...base, id: "wide", name: "Lined, wide", pattern: "lines", spacing: 36, top: 84 },
  { ...base, id: "grid", name: "Grid", pattern: "grid", spacing: 28, color: "#b4c3d3", weight: 0.8 },
  { ...base, id: "dots", name: "Dots", pattern: "dots", spacing: 28, color: "#9aa5b1", weight: 1.6 },
  // Ruled with a margin down the left and room at the top, like an Oxford notepad.
  { ...base, id: "oxford", name: "Oxford", pattern: "lines", spacing: 28, top: 112, margin: 84 },
];

export const DEFAULT_PAPER = "blank";
export const isBuiltIn = (id: string) => BUILT_IN_PAPERS.some((p) => p.id === id);

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

/** A paper from saved settings, made safe (or null when it isn't one). */
export function cleanPaper(v: unknown): Paper | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id) return null;
  const pattern = (["none", "lines", "grid", "dots"] as const).find((p) => p === o.pattern) ?? "none";
  return {
    id: o.id,
    name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 60) : "My paper",
    pattern,
    spacing: num(o.spacing, 10, 120, 28),
    color: typeof o.color === "string" && HEX.test(o.color) ? o.color : LINE,
    weight: num(o.weight, 0.3, 6, 1),
    bg: typeof o.bg === "string" && HEX.test(o.bg) ? o.bg : "",
    top: num(o.top, 0, 400, 0),
    margin: num(o.margin, 0, 350, 0),
    marginColor: typeof o.marginColor === "string" && HEX.test(o.marginColor) ? o.marginColor : base.marginColor,
    ...(typeof o.image === "string" && /^(notebook:\/\/uploads\/|https:\/\/)/.test(o.image) ? { image: o.image } : {}),
  };
}

/** The paper with this id (built-in or yours), or blank paper when there's none (it was deleted, say). */
export function paperById(id: string | undefined, custom: Paper[]): Paper {
  return BUILT_IN_PAPERS.find((p) => p.id === id) ?? custom.find((p) => p.id === id) ?? BUILT_IN_PAPERS[0];
}

/** Ink that shows on a colored page ("" = the page's usual ink). */
export function inkFor(bg: string): string {
  if (!HEX.test(bg)) return "";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.5 ? "#1f1e1b" : "#f4f3f1";
}

/** Where the lines go on a page (y of each), for lined paper. */
export function lineYs(p: Paper): number[] {
  const out: number[] = [];
  for (let y = p.top + p.spacing; y <= PAGE_H - 12; y += p.spacing) out.push(Math.round(y * 10) / 10);
  return out;
}

/** Where a grid's or dots' rows and columns start, so they sit evenly on the page. */
export function gridOffset(p: Paper): { x: number; y: number } {
  return { x: ((PAGE_W % p.spacing) / 2) % p.spacing, y: p.top + (((PAGE_H - p.top) % p.spacing) / 2) % p.spacing };
}
