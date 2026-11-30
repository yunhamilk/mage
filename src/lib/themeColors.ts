// Your own colors for the page background, sidebar, text, page titles and headings. Light mode
// and dark mode each have their own set (a color that reads well on white rarely does on black).
// They're saved in the notebook ("theme.colors"), so every device gets them.
//
// They work by changing the app's color variables (--bg, --text…) in a small <style> element.
// The softer shades (secondary text, borders, hover) are worked out from the text color. The
// sidebar has its own text color: yours, or one picked automatically to read well on the
// sidebar's background.

export type Mode = "light" | "dark";
export type ColorKey = "bg" | "side" | "text" | "sideText" | "title" | "h1" | "h2" | "h3";
export type ColorSet = Partial<Record<ColorKey, string>>;
export interface ThemeColors {
  light?: ColorSet;
  dark?: ColorSet;
}

export const SETTING = "theme.colors";

export const COLOR_FIELDS: { key: ColorKey; label: string; group: "Backgrounds" | "Text" }[] = [
  { key: "bg", label: "Page background", group: "Backgrounds" },
  { key: "side", label: "Sidebar", group: "Backgrounds" },
  { key: "text", label: "Text", group: "Text" },
  { key: "sideText", label: "Sidebar text", group: "Text" },
  { key: "title", label: "Page titles", group: "Text" },
  { key: "h1", label: "Heading 1", group: "Text" },
  { key: "h2", label: "Heading 2", group: "Text" },
  { key: "h3", label: "Heading 3", group: "Text" },
];

/** The built-in colors, as #rrggbb (dark mode's text is 86% white on its background). */
const BUILT_IN: Record<Mode, Record<"bg" | "side" | "text", string>> = {
  light: { bg: "#ffffff", side: "#f8f8f7", text: "#2a2925" },
  dark: { bg: "#191919", side: "#202020", text: "#dfdfdf" },
};

export const isHex = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);

/**
 * The color something actually shows in: yours, or the built-in one. Titles and headings follow
 * the text; the sidebar's text is picked to read well on the sidebar.
 */
export function shownColor(set: ColorSet | undefined, mode: Mode, key: ColorKey): string {
  const own = set?.[key];
  if (own) return own;
  if (key === "bg" || key === "side" || key === "text") return BUILT_IN[mode][key];
  if (key === "sideText") return autoSideText(shownColor(set, mode, "text"), shownColor(set, mode, "side"));
  return shownColor(set, mode, "text");
}

/** The page's text color if it reads well on the sidebar, otherwise near-black or near-white. */
export function autoSideText(text: string, side: string): string {
  if (contrastRatio(text, side) >= 7) return text;
  const dark = "#1f1e1b";
  const light = "#f4f3f1";
  return contrastRatio(dark, side) >= contrastRatio(light, side) ? dark : light;
}

/** Keeps only proper colors (the setting could come from an older or damaged notebook). */
export function cleanColors(value: unknown): ThemeColors {
  const out: ThemeColors = {};
  if (!value || typeof value !== "object") return out;
  for (const mode of ["light", "dark"] as Mode[]) {
    const set = (value as Record<string, unknown>)[mode];
    if (!set || typeof set !== "object") continue;
    const clean: ColorSet = {};
    for (const { key } of COLOR_FIELDS) {
      const c = (set as Record<string, unknown>)[key];
      if (isHex(c)) clean[key] = c.toLowerCase();
    }
    if (Object.keys(clean).length) out[mode] = clean;
  }
  return out;
}

/** The variables one set changes. */
export function cssVars(set: ColorSet | undefined, mode: Mode): string[] {
  if (!set) return [];
  const out: string[] = [];
  const dark = mode === "dark";
  if (set.bg) {
    out.push(`--bg: ${set.bg}`);
    // Boxes and inputs sit a touch apart from the page; menus in dark mode a little lighter.
    out.push(`--bg-subtle: color-mix(in srgb, ${set.bg} ${dark ? 95 : 98}%, ${dark ? "white" : "black"})`);
    if (dark) out.push(`--bg-pop: color-mix(in srgb, ${set.bg} 90%, white)`);
  }
  if (set.side) out.push(`--bg-side: ${set.side}`);
  if (set.text) {
    const t = set.text;
    const mix = (pct: number) => `color-mix(in srgb, ${t} ${pct}%, transparent)`;
    // The same steps as the built-in shades (in dark mode those are measured against 86% white).
    const steps = dark
      ? { "--text-2": 64, "--text-3": 42, "--border": 10.5, "--border-strong": 18.5, "--bg-hover": 6.5, "--bg-active": 10.5 }
      : { "--text-2": 72, "--text-3": 55, "--border": 12, "--border-strong": 20, "--bg-hover": 6, "--bg-active": 10 };
    out.push(`--text: ${t}`);
    for (const [name, pct] of Object.entries(steps)) out.push(`${name}: ${mix(pct)}`);
  }
  // The sidebar's words: whenever its background or the text changes, pick again (or use yours).
  if (set.side || set.text || set.sideText) out.push(`--side-text: ${shownColor(set, mode, "sideText")}`);
  if (set.title) out.push(`--title-color: ${set.title}`);
  if (set.h1) out.push(`--h1-color: ${set.h1}`);
  if (set.h2) out.push(`--h2-color: ${set.h2}`);
  if (set.h3) out.push(`--h3-color: ${set.h3}`);
  return out;
}

/**
 * The style sheet for both sets. Light-mode colors apply when the app shows light (chosen, or
 * matching the system), dark the same. ":root:root" outranks the built-in colors wherever this
 * sheet ends up on the page.
 */
export function themeCss(colors: ThemeColors): string {
  const block = (selector: string, decls: string[]) => (decls.length ? `${selector} { ${decls.join("; ")}; }` : "");
  const parts: string[] = [];
  for (const mode of ["light", "dark"] as Mode[]) {
    const decls = cssVars(colors[mode], mode);
    if (!decls.length) continue;
    parts.push(block(`:root:root[data-theme="${mode}"]`, decls));
    parts.push(`@media (prefers-color-scheme: ${mode}) { ${block(":root:root:not([data-theme])", decls)} }`);
  }
  return parts.join("\n");
}

const STYLE_ID = "mage-theme-colors";

/** Puts your colors on screen (null or {} = the built-in ones). */
export function applyThemeColors(colors: ThemeColors | null | undefined) {
  if (typeof document === "undefined") return;
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = themeCss(cleanColors(colors));
}

// ---------- readability ----------

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = ch.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How far apart two colors are for reading, from 1 (the same) to 21 (black on white). 4.5 or more reads well. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---------- ready-made sets ----------

export const THEME_PRESETS: { name: string; mode: Mode; colors: ColorSet }[] = [
  {
    name: "Paper",
    mode: "light",
    colors: { bg: "#fbf7ef", side: "#f3ede1", text: "#3d362c", title: "#2a241b", h1: "#8b4a1f", h2: "#8b4a1f", h3: "#6b5a45" },
  },
  {
    name: "Sage",
    mode: "light",
    colors: { bg: "#f6f8f4", side: "#ecf0e8", text: "#2f3a31", title: "#23352a", h1: "#3d6a4d", h2: "#46735a", h3: "#56685a" },
  },
  {
    name: "Lavender",
    mode: "light",
    colors: { bg: "#f8f7fc", side: "#efedf8", text: "#34314a", title: "#2a2540", h1: "#6247a8", h2: "#6a50ae", h3: "#625c7d" },
  },
  {
    name: "Midnight",
    mode: "dark",
    colors: { bg: "#141b26", side: "#19212e", text: "#d6dde8", title: "#eef2f8", h1: "#8fb8ff", h2: "#9fc2ff", h3: "#b4c3d8" },
  },
  {
    name: "Forest",
    mode: "dark",
    colors: { bg: "#151b17", side: "#1a221d", text: "#d5ddd5", title: "#edf3ec", h1: "#8fcf9f", h2: "#a3d6ae", h3: "#b7c9ba" },
  },
  {
    name: "Plum",
    mode: "dark",
    colors: { bg: "#1c1620", side: "#221b27", text: "#e0d7e6", title: "#f4eef8", h1: "#d3a6f0", h2: "#dcb7f2", h3: "#c9b9d4" },
  },
];
