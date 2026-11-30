// A drawing block: sketch with a mouse, trackpad or stylus right inside a page.
// Strokes are saved in the block itself, so drawings travel with the page (backups, sync…).
import { useEffect, useMemo, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { getStroke } from "perfect-freehand";
import { Eraser, Pen, Highlighter, Trash2, Undo2 } from "lucide-react";

/** One pen stroke. Points are [x, y, x, y, …] in a 700-unit-wide space, so drawings scale with the page. */
interface Stroke {
  c: string; // color key
  w: number; // pen size
  h?: 1; // highlighter (see-through)
  p: number[];
}

const WIDTH = 700;
const COLORS: Record<string, string> = {
  ink: "currentColor", // black in light mode, white in dark mode
  red: "#e03e3e",
  orange: "#d9730d",
  green: "#0f7b6c",
  blue: "#2383e2",
  purple: "#9065b0",
};
const SIZES = [2, 4, 8];

function strokePath(s: Stroke): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < s.p.length; i += 2) pts.push([s.p[i], s.p[i + 1]]);
  const outline = getStroke(pts, {
    size: s.h ? s.w * 4 : s.w * 2,
    thinning: s.h ? 0 : 0.55,
    smoothing: 0.5,
    streamline: 0.45,
    simulatePressure: !s.h,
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

function parse(json: string): Stroke[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Does any point of the stroke come within `r` of (x, y)? Used by the eraser. */
function touches(s: Stroke, x: number, y: number, r: number) {
  for (let i = 0; i < s.p.length; i += 2) {
    if (Math.hypot(s.p[i] - x, s.p[i + 1] - y) <= r + s.w) return true;
  }
  return false;
}

type Tool = "pen" | "highlighter" | "eraser";

function DrawingView({
  strokesJson,
  height,
  editable,
  onChange,
}: {
  strokesJson: string;
  height: number;
  editable: boolean;
  onChange: (strokes: Stroke[] | null, height?: number) => void;
}) {
  const saved = useMemo(() => parse(strokesJson), [strokesJson]);
  const [strokes, setStrokes] = useState(saved);
  const [current, setCurrent] = useState<Stroke | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState("ink");
  const [size, setSize] = useState(4);
  const [h, setH] = useState(height);
  const svg = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);

  useEffect(() => setStrokes(saved), [saved]);
  useEffect(() => setH(height), [height]);

  const point = (e: React.PointerEvent) => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10] as const;
  };

  const erase = (x: number, y: number) =>
    setStrokes((list) => {
      const next = list.filter((s) => !touches(s, x, y, 6));
      return next.length === list.length ? list : next;
    });

  return (
    <div className={`drawing ${editable ? "editable" : ""}`} contentEditable={false}>
      {editable && (
        <div className="drawing-tools" onMouseDown={(e) => e.preventDefault()}>
          <button className={`dt ${tool === "pen" ? "on" : ""}`} title="Pen" onClick={() => setTool("pen")}>
            <Pen size={15} />
          </button>
          <button
            className={`dt ${tool === "highlighter" ? "on" : ""}`}
            title="Highlighter"
            onClick={() => setTool("highlighter")}
          >
            <Highlighter size={15} />
          </button>
          <button className={`dt ${tool === "eraser" ? "on" : ""}`} title="Eraser" onClick={() => setTool("eraser")}>
            <Eraser size={15} />
          </button>
          <span className="dt-sep" />
          {Object.entries(COLORS).map(([key, value]) => (
            <button
              key={key}
              className={`dt-color ${color === key ? "on" : ""}`}
              title={key === "ink" ? "Black / white" : key}
              style={{ color: value === "currentColor" ? undefined : value }}
              onClick={() => {
                setColor(key);
                if (tool === "eraser") setTool("pen");
              }}
            >
              <span />
            </button>
          ))}
          <span className="dt-sep" />
          {SIZES.map((s) => (
            <button key={s} className={`dt ${size === s ? "on" : ""}`} title={`Size ${s}`} onClick={() => setSize(s)}>
              <span className="dt-size" style={{ width: s + 3, height: s + 3 }} />
            </button>
          ))}
          <span className="spacer" />
          <button
            className="dt"
            title="Undo last stroke"
            disabled={!strokes.length}
            onClick={() => {
              const next = strokes.slice(0, -1);
              setStrokes(next);
              onChange(next);
            }}
          >
            <Undo2 size={15} />
          </button>
          <button
            className="dt"
            title="Clear drawing"
            disabled={!strokes.length}
            onClick={() => {
              if (confirm("Clear this drawing?")) {
                setStrokes([]);
                onChange([]);
              }
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      )}
      <svg
        ref={svg}
        className={`drawing-canvas tool-${tool}`}
        viewBox={`0 0 ${WIDTH} ${h}`}
        preserveAspectRatio="xMinYMin meet"
        style={{ aspectRatio: `${WIDTH} / ${h}` }}
        onPointerDown={(e) => {
          if (!editable || e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          (e.target as Element).setPointerCapture?.(e.pointerId);
          drawing.current = true;
          const [x, y] = point(e);
          if (tool === "eraser") erase(x, y);
          else setCurrent({ c: color, w: size, ...(tool === "highlighter" ? { h: 1 as const } : {}), p: [x, y] });
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const [x, y] = point(e);
          if (tool === "eraser") erase(x, y);
          else setCurrent((c) => (c ? { ...c, p: [...c.p, x, y] } : c));
        }}
        onPointerUp={() => {
          if (!drawing.current) return;
          drawing.current = false;
          if (tool === "eraser") {
            onChange(strokes);
            return;
          }
          if (current) {
            const next = [...strokes, current];
            setStrokes(next);
            setCurrent(null);
            onChange(next);
          }
        }}
      >
        {[...strokes, ...(current ? [current] : [])].map((s, i) => (
          <path
            key={i}
            d={strokePath(s)}
            fill={COLORS[s.c] ?? "currentColor"}
            opacity={s.h ? 0.35 : 1}
          />
        ))}
      </svg>
      {editable && (
        <div
          className="drawing-resize"
          title="Drag to resize"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const startY = e.clientY;
            const startH = h;
            const scale = WIDTH / svg.current!.getBoundingClientRect().width;
            let latest = startH;
            const move = (ev: PointerEvent) => {
              latest = Math.max(120, Math.min(2000, Math.round(startH + (ev.clientY - startY) * scale)));
              setH(latest);
            };
            const up = () => {
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
              onChange(null, latest);
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
          }}
        />
      )}
    </div>
  );
}

export const DrawingBlock = createReactBlockSpec(
  {
    type: "drawing",
    propSchema: {
      strokes: { default: "[]" },
      height: { default: 300 },
    },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <DrawingView
        strokesJson={block.props.strokes}
        height={block.props.height}
        editable={editor.isEditable}
        onChange={(strokes, height) =>
          editor.updateBlock(block, {
            props: {
              ...(strokes ? { strokes: JSON.stringify(strokes) } : {}),
              ...(height ? { height } : {}),
            },
          })
        }
      />
    ),
  },
);
