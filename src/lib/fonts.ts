// Fonts (Settings → Appearance → Font). All of them are already on your computer, so nothing is
// downloaded. Normally the font is used for page titles and writing; "Change all text to this font"
// uses it everywhere (sidebar, databases, menus, Settings).
//
// Saved in the notebook: "theme.font" (a choice below, or "custom"), "theme.fontCustom" (the name of
// a font installed on this computer) and "theme.fontAll".

export type FontChoice = "default" | "system" | "serif" | "rounded" | "mono" | "custom";

const DEFAULT_STACK = '"Inter", ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, sans-serif';

export const FONTS: { id: Exclude<FontChoice, "custom">; label: string; stack: string }[] = [
  { id: "default", label: "Default", stack: DEFAULT_STACK },
  { id: "system", label: "System", stack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  { id: "serif", label: "Serif", stack: '"Iowan Old Style", "Charter", Georgia, Cambria, "Times New Roman", serif' },
  {
    id: "rounded",
    label: "Rounded",
    stack: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", "Varela Round", ui-sans-serif, sans-serif',
  },
  { id: "mono", label: "Mono", stack: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace' },
];

/** A font name that's safe to put in a style: letters, numbers, spaces, dashes, dots and underscores. */
export function cleanFontName(name: string): string {
  return name
    .replace(/[^A-Za-z0-9 ._-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function asChoice(v: unknown): FontChoice {
  return v === "custom" || FONTS.some((f) => f.id === v) ? (v as FontChoice) : "default";
}

/** The CSS font list for a choice (a custom font falls back to the default when it's missing). */
export function fontStack(choice: FontChoice, custom = ""): string {
  if (choice === "custom") {
    const name = cleanFontName(custom);
    return name ? `"${name}", ${DEFAULT_STACK}` : DEFAULT_STACK;
  }
  return FONTS.find((f) => f.id === choice)?.stack ?? DEFAULT_STACK;
}

/** Puts the font on screen: for pages only, or (`everywhere`) for all text. */
export function applyFont(choice: unknown, custom: unknown = "", everywhere: unknown = false) {
  const c = asChoice(choice);
  const root = document.documentElement;
  if (c === "default") root.style.removeProperty("--page-font");
  else root.style.setProperty("--page-font", fontStack(c, typeof custom === "string" ? custom : ""));
  if (everywhere === true && c !== "default") root.setAttribute("data-font-all", "");
  else root.removeAttribute("data-font-all");
}
