// Colors: the built-in Notion-like colors, your own colors for tags and statuses, and the
// app's accent color. Your colors are saved in the notebook, so they come along to every device.
import type { OptionColor } from "./types.ts";

export interface CustomColor {
  id: string;
  name: string;
  color: string; // "#rrggbb"
}

export const BUILT_IN: OptionColor[] = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];

/** Ready-made palettes you can add in one click. */
export const PRESETS: { name: string; colors: [string, string][] }[] = [
  { name: "Pastel", colors: [["Peach", "#f7b7a3"], ["Butter", "#f6e3a1"], ["Mint", "#b5e3c7"], ["Sky", "#a9d3f0"], ["Lilac", "#cdb8ea"], ["Rose", "#f2b6cf"]] },
  { name: "Earth", colors: [["Clay", "#c2734f"], ["Sand", "#d8b779"], ["Moss", "#7d8f4e"], ["Pine", "#3f6b55"], ["Slate", "#5b6b7a"], ["Bark", "#7a5a45"]] },
  { name: "Ocean", colors: [["Lagoon", "#1fa2a6"], ["Deep", "#20508c"], ["Seafoam", "#7fd1b9"], ["Coral", "#f07f6c"], ["Shell", "#efd9c4"], ["Storm", "#5a6f86"]] },
  { name: "Bold", colors: [["Cherry", "#e0245e"], ["Tangerine", "#ff7a00"], ["Lemon", "#f5c400"], ["Lime", "#52b800"], ["Electric", "#1e6bff"], ["Grape", "#8c3fff"]] },
];

export const ACCENTS = ["#2383e2", "#0f7b6c", "#9065b0", "#e03e3e", "#d9730d", "#37352f"];

export const isHex = (c: string) => /^#[0-9a-f]{6}$/i.test(c);

/** Class and inline style for a chip in any color (built-in name or "#rrggbb"). */
export function chipStyle(color: OptionColor): { className: string; style?: Record<string, string> } {
  if (!isHex(color)) return { className: `c-${color}` };
  return {
    className: "c-custom",
    style: { "--chip": color } as Record<string, string>,
  };
}

/** A soft background in a color (for rows and cards picked out by color rules). */
export function tint(color: string): string {
  return isHex(color) ? `color-mix(in srgb, ${color} 18%, var(--bg))` : `var(--c-${color}-bg)`;
}

/** A strong version of a color (bars, edges). */
export function solid(color: string): string {
  return isHex(color) ? color : `var(--c-${color}-dot)`;
}

/** Sets the font used for page text: "default", "serif" or "mono". */
export function applyFont(font: string | null) {
  if (font === "serif" || font === "mono") document.documentElement.setAttribute("data-font", font);
  else document.documentElement.removeAttribute("data-font");
}

/** Sets the app's accent color (buttons, links, highlights). null = the default blue. */
export function applyAccent(color: string | null) {
  const root = document.documentElement.style;
  if (!color || !isHex(color)) {
    for (const v of ["--accent", "--accent-hover", "--accent-soft"]) root.removeProperty(v);
    return;
  }
  root.setProperty("--accent", color);
  root.setProperty("--accent-hover", `color-mix(in srgb, ${color} 85%, black)`);
  root.setProperty("--accent-soft", `color-mix(in srgb, ${color} 16%, transparent)`);
}
