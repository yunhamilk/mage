// Settings → Appearance → Text and backgrounds: your own colors for the page, sidebar, text,
// sidebar text, titles and headings, kept separately for light mode and dark mode, with a small
// preview, ready-made sets, and a warning when something would be hard to read.
import { useEffect, useRef, useState } from "react";
import { RotateCcw, AlertTriangle, X } from "lucide-react";
import { notebook } from "../engine/workspace.ts";
import { useTheme } from "./theme.ts";
import {
  COLOR_FIELDS,
  SETTING,
  THEME_PRESETS,
  applyThemeColors,
  cleanColors,
  contrastRatio,
  isHex,
  shownColor,
  type ColorKey,
  type ColorSet,
  type Mode,
  type ThemeColors,
} from "../lib/themeColors.ts";

const FOLLOWS_TEXT = new Set<ColorKey>(["title", "h1", "h2", "h3"]);

export function ThemeColorEditor() {
  const showing = useTheme();
  const [mode, setMode] = useState<Mode>(showing);
  const [colors, setColors] = useState<ThemeColors>(() => cleanColors(notebook().getSetting(SETTING)));

  // The screen changes straight away; saving waits until you stop dragging a color picker.
  const pending = useRef<ThemeColors | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const value = pending.current;
    pending.current = null;
    if (value) notebook().setSetting(SETTING, Object.keys(value).length ? value : null);
  };
  useEffect(() => save, []); // save anything left when leaving Settings
  const update = (next: ThemeColors) => {
    setColors(next);
    applyThemeColors(next);
    pending.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 400);
  };

  const set: ColorSet = colors[mode] ?? {};
  const setColor = (key: ColorKey, value: string | null) => {
    const nextSet: ColorSet = { ...set };
    if (value) nextSet[key] = value.toLowerCase();
    else delete nextSet[key];
    const next: ThemeColors = { ...colors };
    if (Object.keys(nextSet).length) next[mode] = nextSet;
    else delete next[mode];
    update(next);
  };
  const resetMode = () => {
    const next: ThemeColors = { ...colors };
    delete next[mode];
    update(next);
  };

  // Text needs more contrast than big titles and headings to stay easy to read. The sidebar's
// text is measured against the sidebar.
  const shown = (k: ColorKey) => shownColor(set, mode, k);
  const small = new Set<ColorKey>(["text", "sideText"]);
  const hard = COLOR_FIELDS.filter(
    (f) =>
      f.group === "Text" &&
      contrastRatio(shown(f.key), shown(f.key === "sideText" ? "side" : "bg")) < (small.has(f.key) ? 4.5 : 3),
  ).map((f) => f.label);
  const presets = THEME_PRESETS.filter((p) => p.mode === mode);

  return (
    <>
      <h3>Text and backgrounds</h3>
      <p className="muted small">
        Pick your own colors. Light mode and dark mode each keep their own set, so both stay easy to read.
      </p>
      <div className="segmented small theme-mode">
        {(["light", "dark"] as Mode[]).map((m) => (
          <button key={m} className={mode === m ? "active" : ""} onClick={() => setMode(m)}>
            {m === "light" ? "Light mode" : "Dark mode"}
            {colors[m] ? " •" : ""}
          </button>
        ))}
      </div>
      {mode !== showing && (
        <p className="muted small">
          Mage is in {showing} mode right now, so these colors only show in the preview. Choose {mode === "dark" ? "Dark" : "Light"} at the
          top of Appearance to see them everywhere.
        </p>
      )}
      <div className="theme-colors">
        <div className="theme-color-list">
          {(["Backgrounds", "Text"] as const).map((group) => (
            <div key={group} className="theme-color-group">
              <div className="theme-color-group-name">{group}</div>
              {COLOR_FIELDS.filter((f) => f.group === group).map((f) => (
                <ColorRow
                  key={`${mode}-${f.key}`}
                  label={f.label}
                  value={shown(f.key)}
                  own={!!set[f.key]}
                  note={FOLLOWS_TEXT.has(f.key) ? "same as text" : f.key === "sideText" ? "automatic" : "built-in"}
                  onChange={(v) => setColor(f.key, v)}
                />
              ))}
            </div>
          ))}
        </div>
        <ThemePreview set={set} mode={mode} />
      </div>
      {hard.length > 0 && (
        <p className="notice theme-warning">
          <AlertTriangle size={15} /> Hard to read on this background: {hard.join(", ")}. Try a {mode === "dark" ? "lighter" : "darker"}{" "}
          color.
        </p>
      )}
      <div className="button-row theme-presets">
        <span className="muted small">Start from</span>
        {presets.map((p) => (
          <button key={p.name} className="btn sm" onClick={() => update({ ...colors, [mode]: { ...p.colors } })}>
            <span className="preset-dots">
              {[p.colors.bg, p.colors.text, p.colors.h1].map((c, i) => (
                <span key={i} style={{ background: c }} />
              ))}
            </span>
            {p.name}
          </button>
        ))}
        {colors[mode] && (
          <button className="btn sm ghost" onClick={resetMode}>
            <RotateCcw size={13} /> Built-in {mode} colors
          </button>
        )}
      </div>
    </>
  );
}

function ColorRow({
  label,
  value,
  own,
  note,
  onChange,
}: {
  label: string;
  value: string;
  own: boolean;
  note: string;
  onChange: (v: string | null) => void;
}) {
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  return (
    <div className="theme-color-row">
      <label className="theme-swatch" style={{ background: value }} title={`Pick a color for ${label}`}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      </label>
      <span className="theme-color-label">
        {label}
        {!own && <span className="theme-color-note">{note}</span>}
      </span>
      <input
        className="input theme-hex"
        value={typed}
        spellCheck={false}
        maxLength={7}
        aria-label={`${label} color code`}
        onChange={(e) => {
          setTyped(e.target.value);
          const v = e.target.value.trim();
          const hex = v.startsWith("#") ? v : `#${v}`;
          if (isHex(hex)) onChange(hex);
        }}
        onBlur={() => setTyped(value)}
      />
      {own ? (
        <button className="icon-btn" title={note === "built-in" ? "Use the built-in color" : note === "automatic" ? "Pick automatically" : "Use the text color"} onClick={() => onChange(null)}>
          <X size={14} />
        </button>
      ) : (
        <span className="theme-reset-gap" />
      )}
    </div>
  );
}

/** A tiny page in the chosen colors. */
function ThemePreview({ set, mode }: { set: ColorSet; mode: Mode }) {
  const c = (k: ColorKey) => shownColor(set, mode, k);
  const soft = (pct: number, base = c("text")) => `color-mix(in srgb, ${base} ${pct}%, transparent)`;
  return (
    <div className="theme-preview" style={{ background: c("bg"), color: c("text"), borderColor: soft(16) }} aria-label="Preview">
      <div className="tp-side" style={{ background: c("side"), color: soft(86, c("sideText")), borderColor: soft(10) }}>
        <div className="tp-item" style={{ background: soft(11, c("sideText")), color: c("sideText") }}>
          Home
        </div>
        <div className="tp-item">All pages</div>
        <div className="tp-item">Journal</div>
        <div className="tp-item">Tasks</div>
      </div>
      <div className="tp-page">
        <div className="tp-title" style={{ color: c("title") }}>
          Weekend trip
        </div>
        <div className="tp-h1" style={{ color: c("h1") }}>
          Heading 1
        </div>
        <p>Pack light, and leave room for the Saturday market.</p>
        <div className="tp-h2" style={{ color: c("h2") }}>
          Heading 2
        </div>
        <p>Train at 9:40 from platform 3.</p>
        <div className="tp-h3" style={{ color: c("h3") }}>
          Heading 3
        </div>
        <p style={{ color: soft(65) }}>Notes and dates look like this.</p>
      </div>
    </div>
  );
}
