// Settings → Appearance → Font: the font for page titles and writing (or, with "Change all text to
// this font", for everything). "Other…" takes any font installed on this computer.
import { useEffect, useMemo, useRef, useState } from "react";
import { notebook } from "../engine/workspace.ts";
import { FONTS, applyFont, asChoice, cleanFontName, fontStack, type FontChoice } from "../lib/fonts.ts";

// Suggestions for "Other…" (only the ones this computer has are offered).
const COMMON = [
  "Avenir Next",
  "Helvetica Neue",
  "Futura",
  "Gill Sans",
  "Optima",
  "Georgia",
  "Palatino",
  "Baskerville",
  "Didot",
  "Hoefler Text",
  "American Typewriter",
  "Courier New",
  "Comic Sans MS",
  "Trebuchet MS",
  "Verdana",
  "Segoe UI",
  "Calibri",
  "Cambria",
  "Garamond",
  "Times New Roman",
];

/** Whether a font is installed: text in it measures differently from the fallback fonts. */
function installed(name: string): boolean | null {
  const n = cleanFontName(name);
  if (!n) return null;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return null;
  const sample = "mmmmmmmmmmlli1WWwQ@#ÅÉ";
  return ["monospace", "serif", "sans-serif"].some((base) => {
    ctx.font = `72px ${base}`;
    const plain = ctx.measureText(sample).width;
    ctx.font = `72px "${n}", ${base}`;
    return ctx.measureText(sample).width !== plain;
  });
}

export function FontSettings() {
  const nb = notebook();
  const [choice, setChoice] = useState<FontChoice>(() => asChoice(nb.getSetting("theme.font")));
  const [custom, setCustom] = useState(() => String(nb.getSetting("theme.fontCustom") ?? ""));
  const [all, setAll] = useState(() => nb.getSetting("theme.fontAll") === true);
  const suggestions = useMemo(() => COMMON.filter((f) => installed(f)), []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Show it straight away; save once typing stops (or when leaving Settings).
  const latest = useRef({ choice, custom, all });
  const save = () => {
    timer.current = null;
    const { choice: c, custom: name, all: everywhere } = latest.current;
    const clean = cleanFontName(name);
    nb.setSetting("theme.font", c === "default" ? null : c);
    nb.setSetting("theme.fontCustom", c === "custom" && clean ? clean : null);
    nb.setSetting("theme.fontAll", everywhere ? true : null);
  };
  const update = (c: FontChoice, name: string, everywhere: boolean) => {
    latest.current = { choice: c, custom: name, all: everywhere };
    setChoice(c);
    setCustom(name);
    setAll(everywhere);
    applyFont(c, name, everywhere);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 400);
  };
  useEffect(
    () => () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      save();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const found = choice === "custom" ? installed(custom) : null;
  return (
    <>
      <div className="setting-row">
        <span>
          Font
          <span className="setting-hint">
            {all && choice !== "default" ? "Used for all text." : "Used for page titles and writing."}
          </span>
        </span>
        <div className="segmented font-choices">
          {FONTS.map((f) => (
            <button
              key={f.id}
              className={choice === f.id ? "active" : ""}
              style={{ fontFamily: f.stack }}
              // Back to Default also turns "all text" off, so picking a font later starts with pages only.
              onClick={() => update(f.id, custom, f.id === "default" ? false : all)}
            >
              {f.label}
            </button>
          ))}
          <button className={choice === "custom" ? "active" : ""} onClick={() => update("custom", custom || suggestions[0] || "", all)}>
            Other…
          </button>
        </div>
      </div>
      {choice === "custom" && (
        <div className="setting-row font-custom">
          <span>
            Font on this computer
            <span className="setting-hint">Type its name, or pick one from the list.</span>
          </span>
          <input
            className="input"
            list="font-suggestions"
            value={custom}
            placeholder="Font name, like Avenir Next"
            spellCheck={false}
            style={{ fontFamily: fontStack("custom", custom) }}
            onChange={(e) => update("custom", e.target.value, all)}
          />
          <datalist id="font-suggestions">
            {suggestions.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
          {found === false && (
            <p className="setting-hint warn font-missing">
              "{cleanFontName(custom)}" isn't on this computer, so the default font is used. Other devices use it only if they have it
              too.
            </p>
          )}
        </div>
      )}
      <label className="setting-row">
        <span>
          Change all text to this font
          <span className="setting-hint">
            {choice === "default"
              ? "Choose a font above first."
              : "The sidebar, databases, menus and Settings too, not just pages."}
          </span>
        </span>
        <span className="switch">
          <input type="checkbox" checked={all} disabled={choice === "default"} onChange={(e) => update(choice, custom, e.target.checked)} />
          <span />
        </span>
      </label>
    </>
  );
}
