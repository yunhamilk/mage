// Pick a color for a tag/status: the built-in ones, plus your own colors (Settings → Appearance).
import { useEffect, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { Popover } from "./Popover.tsx";
import { BUILT_IN, chipStyle, type CustomColor } from "../lib/palette.ts";
import { notebook } from "../engine/workspace.ts";

export const myColors = (): CustomColor[] => {
  try {
    return notebook().getSetting<CustomColor[]>("palette.custom") ?? [];
  } catch {
    return [];
  }
};

export function addMyColor(color: string, name = "My color") {
  const list = myColors();
  if (list.some((c) => c.color.toLowerCase() === color.toLowerCase())) return;
  notebook().setSetting("palette.custom", [...list, { id: crypto.randomUUID(), name, color }]);
}

export function ColorSwatch({ color }: { color: string }) {
  const { className, style } = chipStyle(color);
  return <span className={`swatch ${className}`} style={style} />;
}

export function ColorPicker({
  anchor,
  value,
  onPick,
  onClose,
}: {
  anchor: HTMLElement;
  value: string;
  onPick: (color: string) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState(myColors);
  const input = useRef<HTMLInputElement>(null);
  const pick = (c: string) => {
    onPick(c);
    onClose();
  };
  // The browser's "change" event fires once, when you finish choosing in the color window.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const done = () => {
      addMyColor(el.value);
      setCustom(myColors());
      onPick(el.value);
      onClose();
    };
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, [onPick, onClose]);
  return (
    <Popover anchor={anchor} onClose={onClose} width={236}>
      <div className="menu-hint">Colors</div>
      <div className="swatch-grid">
        {BUILT_IN.map((c) => (
          <button key={c} className="swatch-btn" title={c} onClick={() => pick(c)}>
            <ColorSwatch color={c} />
            {value === c && <Check size={12} className="swatch-check" />}
          </button>
        ))}
      </div>
      <div className="menu-hint">My colors</div>
      <div className="swatch-grid">
        {custom.map((c) => (
          <button key={c.id} className="swatch-btn" title={c.name} onClick={() => pick(c.color)}>
            <ColorSwatch color={c.color} />
            {value === c.color && <Check size={12} className="swatch-check" />}
          </button>
        ))}
        <label className="swatch-btn add" title="Add a color">
          <Plus size={14} />
          <input ref={input} type="color" defaultValue="#7c5cff" />
        </label>
      </div>
    </Popover>
  );
}
