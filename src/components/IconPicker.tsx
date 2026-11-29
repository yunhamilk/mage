import { useState } from "react";
import { Popover } from "./Popover.tsx";

const EMOJI = (
  "📄 📝 📓 📔 📒 📕 📗 📘 📙 📚 🗒️ 🗃️ 🗂️ 📁 📌 📎 ✅ ☑️ ⭐ 🌟 ✨ 💡 🔥 🎯 🚀 🏁 🗓️ ⏰ ⌛ 🔔 " +
  "💼 🏠 🏫 🎓 🧪 🔬 💻 📱 🎨 🎵 🎮 📷 🎬 ✏️ 🖊️ 🧶 🧵 🪡 🌱 🌸 🌻 🍀 🌙 ☀️ 🌈 ❄️ 🌊 🍎 🍳 ☕ " +
  "🏃 🧘 💪 🛒 💰 💳 ✈️ 🗺️ 🧳 🎁 ❤️ 🧡 💛 💚 💙 💜 🤍 🖤 😀 😊 🥳 🤔 😴 🐱 🐶 🦊 🐻 🐸 🦋"
).split(" ");

export function IconPicker({
  anchor,
  onPick,
  onClose,
}: {
  anchor: HTMLElement | null;
  onPick: (icon: string | null) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState("");
  return (
    <Popover anchor={anchor} onClose={onClose} width={320}>
      <div className="icon-picker">
        <div className="icon-picker-head">
          <input
            className="input"
            placeholder="Paste any emoji…"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && custom.trim()) {
                onPick(Array.from(custom.trim())[0]);
                onClose();
              }
            }}
          />
          <button
            className="btn ghost"
            onClick={() => {
              onPick(null);
              onClose();
            }}
          >
            Remove
          </button>
        </div>
        <div className="icon-grid">
          {EMOJI.map((e) => (
            <button
              key={e}
              className="icon-cell"
              onClick={() => {
                onPick(e);
                onClose();
              }}
            >
              {e}
            </button>
          ))}
        </div>
      </div>
    </Popover>
  );
}
