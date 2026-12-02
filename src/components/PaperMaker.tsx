// Make your own drawing paper: lines, a grid or dots, how far apart, their color and thickness, the
// page's color, room at the top, a margin line, or a picture printed on every page (a planner page,
// say). Opens from the Paper button in the drawing window and from Settings → Drawings.
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImagePlus, Trash2, X } from "lucide-react";
import { notebook } from "../engine/workspace.ts";
import { PaperThumb } from "./Paper.tsx";
import { BUILT_IN_PAPERS, cleanPaper, type Paper, type Pattern } from "../lib/paper.ts";

const LINE_COLORS = ["#8fb0d8", "#b4c3d3", "#9aa5b1", "#9cc5a1", "#e8a5b8", "#b9a6e0", "#555555"];
const PAGE_COLORS = ["", "#fbf6e9", "#fff7cc", "#eaf6ee", "#eaf2fb", "#fbeef2", "#f1f1ef", "#26282b"];
const PATTERNS: { id: Pattern; label: string }[] = [
  { id: "none", label: "Plain" },
  { id: "lines", label: "Lines" },
  { id: "grid", label: "Grid" },
  { id: "dots", label: "Dots" },
];

export function PaperMaker({
  initial,
  onSave,
  onDelete,
  onClose,
}: {
  /** One of your papers to change; none = a new one. */
  initial?: Paper;
  onSave: (p: Paper) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [p, setP] = useState<Paper>(() => initial ?? { ...BUILT_IN_PAPERS[1], id: crypto.randomUUID().slice(0, 8), name: "My paper" });
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Paper>) => setP((cur) => ({ ...cur, ...patch }));
  const what = p.pattern === "dots" ? "dots" : "lines";

  const addPicture = async (file: File) => {
    setBusy(true);
    try {
      const ext = file.name.includes(".") ? file.name.split(".").pop()! : (file.type.split("/")[1] ?? "png");
      set({ image: await notebook().putFile(file, ext) });
    } catch {
      alert("Couldn't add that picture. Check there's space on your computer and try again.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop paper-maker-backdrop" onMouseDown={onClose}>
      <div className="modal paper-maker" role="dialog" aria-label={initial ? "Change paper" : "Make your own paper"} onMouseDown={(e) => e.stopPropagation()}>
        <header className="paper-maker-head">
          <h2>{initial ? "Change paper" : "Make your own paper"}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="paper-maker-body">
          <div className="paper-maker-form">
            <label className="pm-row">
              <span>Name</span>
              <input className="input" value={p.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
            </label>

            {!initial && (
              <div className="pm-row">
                <span className="pm-nowrap">Start from</span>
                <div className="pm-chips">
                  {BUILT_IN_PAPERS.map((b) => (
                    <button key={b.id} className="pm-chip" onClick={() => setP((cur) => ({ ...b, id: cur.id, name: cur.name, image: cur.image }))}>
                      {b.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pm-row">
              <span>Pattern</span>
              <div className="segmented">
                {PATTERNS.map((x) => (
                  <button key={x.id} className={p.pattern === x.id ? "active" : ""} onClick={() => set({ pattern: x.id })}>
                    {x.label}
                  </button>
                ))}
              </div>
            </div>

            {p.pattern !== "none" && (
              <>
                <Slider label={`Space between ${what}`} min={10} max={80} step={1} value={p.spacing} onChange={(spacing) => set({ spacing })} />
                <Slider
                  label={p.pattern === "dots" ? "Dot size" : "Line thickness"}
                  min={0.4}
                  max={p.pattern === "dots" ? 5 : 4}
                  step={0.2}
                  value={p.weight}
                  onChange={(weight) => set({ weight })}
                />
                <div className="pm-row">
                  <span>{p.pattern === "dots" ? "Dot color" : "Line color"}</span>
                  <Colors colors={LINE_COLORS} value={p.color} onPick={(color) => set({ color })} />
                </div>
              </>
            )}

            <div className="pm-row">
              <span>Page color</span>
              <Colors colors={PAGE_COLORS} value={p.bg} onPick={(bg) => set({ bg })} />
            </div>

            <Slider label="Room at the top" min={0} max={300} step={2} value={p.top} onChange={(top) => set({ top })} />

            <label className="pm-row pm-switch">
              <span>Margin line down the left</span>
              <span className="switch">
                <input type="checkbox" checked={p.margin > 0} onChange={(e) => set({ margin: e.target.checked ? 84 : 0 })} />
                <span />
              </span>
            </label>
            {p.margin > 0 && (
              <>
                <Slider label="Margin" min={20} max={300} step={2} value={p.margin} onChange={(margin) => set({ margin })} />
                <div className="pm-row">
                  <span>Margin color</span>
                  <Colors colors={["#e88a8a", "#8fb0d8", "#9cc5a1", "#9aa5b1"]} value={p.marginColor} onPick={(marginColor) => set({ marginColor })} />
                </div>
              </>
            )}

            <div className="pm-row">
              <span>
                Picture
                <span className="setting-hint">Printed on every page, under the {what}: a planner page, a worksheet…</span>
              </span>
              <span className="pm-picture">
                <button className="btn sm" disabled={busy} onClick={() => fileInput.current?.click()}>
                  <ImagePlus size={14} /> {busy ? "Adding…" : p.image ? "Change" : "Add a picture"}
                </button>
                {p.image && (
                  <button className="btn sm" onClick={() => set({ image: undefined })}>
                    Remove
                  </button>
                )}
              </span>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void addPicture(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
          <div className="paper-maker-preview">
            <PaperThumb paper={p} />
          </div>
        </div>
        <footer className="paper-maker-foot">
          {initial && onDelete && (
            <button
              className="btn danger"
              onClick={() => {
                if (confirm(`Delete “${p.name}”? Pages using it get blank paper.`)) onDelete();
              }}
            >
              <Trash2 size={14} /> Delete
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onSave(cleanPaper(p)!)}>
            {initial ? "Save" : "Save and use it"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function Slider({ label, min, max, step, value, onChange }: { label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="pm-row">
      <span>{label}</span>
      <span className="pm-slider">
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="pm-num">{Math.round(value * 10) / 10}</span>
      </span>
    </label>
  );
}

function Colors({ colors, value, onPick }: { colors: string[]; value: string; onPick: (c: string) => void }) {
  const own = value && !colors.includes(value);
  return (
    <span className="pm-colors">
      {colors.map((c) => (
        <button
          key={c || "plain"}
          className={`pm-color ${value === c ? "on" : ""} ${c ? "" : "plain"}`}
          style={c ? { background: c } : undefined}
          title={c || "Plain (white, or dark in dark mode)"}
          aria-label={c || "Plain"}
          onClick={() => onPick(c)}
        />
      ))}
      <label className={`pm-color pm-any ${own ? "on" : ""}`} title="Any color" style={own ? { background: value } : undefined}>
        <input type="color" value={value || "#ffffff"} onChange={(e) => onPick(e.target.value)} aria-label="Any color" />
      </label>
    </span>
  );
}
