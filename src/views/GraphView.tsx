// A map of your notebook, like Obsidian's graph view: every page is a dot, lines show which pages
// are inside which (thin) and which pages link to each other with @ (thicker).
// Drag dots around, scroll to zoom, drag the background to move, click a dot to open the page.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { Crosshair } from "lucide-react";
import { displayTitle, isRow, useStore } from "../store.ts";
import { notebook } from "../engine/workspace.ts";
import { navigate, pageHref } from "../lib/router.ts";

interface Node extends SimulationNodeDatum {
  id: string;
  label: string;
  icon: string | null;
  kind: "page" | "database" | "row";
  degree: number;
}
interface Link extends SimulationLinkDatum<Node> {
  kind: "inside" | "link" | "combines";
}

const PREFS_KEY = "notebook.graph";
function readPrefs() {
  try {
    return { rows: true, nesting: true, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") };
  } catch {
    return { rows: true, nesting: true };
  }
}

export function GraphView({ focus }: { focus: string | null }) {
  const pages = useStore((s) => s.pages);
  const [prefs, setPrefs] = useState<{ rows: boolean; nesting: boolean }>(readPrefs);
  const [hover, setHover] = useState<string | null>(focus);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [, setTick] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  const sim = useRef<Simulation<Node, Link> | null>(null);
  const size = useRef({ w: 800, h: 600 });

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
  }, [prefs]);

  // Work out the dots and lines.
  const { nodes, links } = useMemo(() => {
    const nb = notebook();
    const live = Object.values(pages).filter((p) => !p.trashedAt);
    const kept = live.filter((p) => prefs.rows || !isRow(p, pages));
    const ids = new Set(kept.map((p) => p.id));
    const links: Link[] = [];
    const seen = new Set<string>();
    for (const p of kept) {
      if (prefs.nesting && p.parentId && ids.has(p.parentId)) links.push({ source: p.parentId, target: p.id, kind: "inside" });
      for (const src of p.schema?.sources ?? []) if (ids.has(src)) links.push({ source: p.id, target: src, kind: "combines" });
      for (const to of nb.linksFrom(p.id)) {
        const key = [p.id, to].sort().join("|");
        if (ids.has(to) && !seen.has(key)) {
          seen.add(key);
          links.push({ source: p.id, target: to, kind: "link" });
        }
      }
    }
    const degree = new Map<string, number>();
    for (const l of links) {
      degree.set(l.source as string, (degree.get(l.source as string) ?? 0) + 1);
      degree.set(l.target as string, (degree.get(l.target as string) ?? 0) + 1);
    }
    // Keep dots where they were if the graph is rebuilt (e.g. a toggle), so it doesn't jump.
    const old = new Map((sim.current?.nodes() ?? []).map((n) => [n.id, n]));
    const nodes: Node[] = kept.map((p) => ({
      id: p.id,
      label: displayTitle(p),
      icon: p.icon,
      kind: p.kind === "database" ? "database" : isRow(p, pages) ? "row" : "page",
      degree: degree.get(p.id) ?? 0,
      x: old.get(p.id)?.x,
      y: old.get(p.id)?.y,
    }));
    return { nodes, links };
  }, [pages, prefs]);

  // Run the physics that spreads the dots out.
  useEffect(() => {
    const s = forceSimulation(nodes)
      .force(
        "link",
        forceLink<Node, Link>(links)
          .id((d) => d.id)
          .distance((l) => (l.kind === "inside" ? 45 : 80))
          .strength((l) => (l.kind === "inside" ? 0.8 : 0.4)),
      )
      .force("charge", forceManyBody().strength(-140).distanceMax(400))
      .force("center", forceCenter(0, 0))
      .force("x", forceX(0).strength(0.04))
      .force("y", forceY(0).strength(0.04))
      .force("collide", forceCollide<Node>((d) => radius(d) + 3))
      .on("tick", () => setTick((t) => t + 1));
    sim.current = s;
    return () => {
      s.stop();
    };
  }, [nodes, links]);

  // Fit the view to the window.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      size.current = { w: r.width, h: r.height };
      setTick((t) => t + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Once the dots have settled a little: center on the focused page, or fit everything in view.
  const fit = () => {
    const ns = sim.current?.nodes() ?? [];
    if (!ns.length) return;
    const xs = ns.map((n) => n.x ?? 0);
    const ys = ns.map((n) => n.y ?? 0);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const { w, h } = size.current;
    const k = Math.min(2, Math.max(0.3, Math.min((w - 120) / (maxX - minX || 1), (h - 120) / (maxY - minY || 1))));
    setView({ k, x: -((minX + maxX) / 2) * k, y: -((minY + maxY) / 2) * k });
  };
  useEffect(() => {
    const t = setTimeout(() => {
      const n = focus && sim.current?.nodes().find((x) => x.id === focus);
      if (n) setView({ x: -(n.x ?? 0) * 1.4, y: -(n.y ?? 0) * 1.4, k: 1.4 });
      else fit();
    }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of links) {
      const a = typeof l.source === "object" ? (l.source as Node).id : (l.source as string);
      const b = typeof l.target === "object" ? (l.target as Node).id : (l.target as string);
      if (!m.has(a)) m.set(a, new Set());
      if (!m.has(b)) m.set(b, new Set());
      m.get(a)!.add(b);
      m.get(b)!.add(a);
    }
    return m;
  }, [links]);

  const toGraph = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return {
      x: (clientX - r.left - r.width / 2 - view.x) / view.k,
      y: (clientY - r.top - r.height / 2 - view.y) / view.k,
    };
  };

  const dragNode = (e: React.PointerEvent, n: Node) => {
    e.stopPropagation();
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    sim.current?.alphaTarget(0.3).restart();
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 3) moved = true;
      const p = toGraph(ev.clientX, ev.clientY);
      n.fx = p.x;
      n.fy = p.y;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      sim.current?.alphaTarget(0);
      n.fx = null;
      n.fy = null;
      if (!moved) navigate(pageHref(n.id));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const pan = (e: React.PointerEvent) => {
    const start = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    const move = (ev: PointerEvent) =>
      setView((v) => ({ ...v, x: start.vx + ev.clientX - start.x, y: start.vy + ev.clientY - start.y }));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const active = hover ? new Set([hover, ...(neighbors.get(hover) ?? [])]) : null;
  const { w, h } = size.current;

  return (
    <div className="graph">
      <div className="graph-controls">
        <label className="row-toggle">
          <input type="checkbox" checked={prefs.rows} onChange={(e) => setPrefs({ ...prefs, rows: e.target.checked })} />
          Database rows
        </label>
        <label className="row-toggle">
          <input
            type="checkbox"
            checked={prefs.nesting}
            onChange={(e) => setPrefs({ ...prefs, nesting: e.target.checked })}
          />
          Pages inside pages
        </label>
        <button className="btn ghost sm" onClick={fit} title="Fit everything in view">
          <Crosshair size={14} /> Fit
        </button>
        <span className="graph-legend">
          <span className="legend-line inside" /> inside
          <span className="legend-line link" /> @ link
          <span className="legend-line combines" /> combines
        </span>
      </div>
      {nodes.length === 0 ? (
        <div className="empty-state">Nothing to show yet.</div>
      ) : (
        <svg
          ref={svg}
          className="graph-canvas"
          onPointerDown={pan}
          onWheel={(e) => {
            const r = svg.current!.getBoundingClientRect();
            const mx = e.clientX - r.left - r.width / 2;
            const my = e.clientY - r.top - r.height / 2;
            setView((v) => {
              const k = Math.min(4, Math.max(0.2, v.k * Math.exp(-e.deltaY * 0.0015)));
              // Zoom toward the mouse.
              return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k };
            });
          }}
        >
          <g transform={`translate(${w / 2 + view.x},${h / 2 + view.y}) scale(${view.k})`}>
            {links.map((l, i) => {
              const a = l.source as Node;
              const b = l.target as Node;
              if (a.x === undefined || b.x === undefined) return null;
              const lit = active && active.has(a.id) && active.has(b.id) && (a.id === hover || b.id === hover);
              return (
                <line
                  key={i}
                  className={`edge ${l.kind} ${active ? (lit ? "lit" : "dim") : ""}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                />
              );
            })}
            {nodes.map((n) => {
              if (n.x === undefined) return null;
              const r = radius(n);
              const dim = active && !active.has(n.id);
              const showLabel =
                !dim && (active?.has(n.id) || (n.kind === "row" ? view.k > 1.3 : view.k > 0.55));
              return (
                <g
                  key={n.id}
                  className={`node ${n.kind} ${n.id === hover ? "hover" : ""} ${dim ? "dim" : ""} ${n.id === focus ? "focus" : ""}`}
                  transform={`translate(${n.x},${n.y})`}
                  onPointerDown={(e) => dragNode(e, n)}
                  onPointerEnter={() => setHover(n.id)}
                  onPointerLeave={() => setHover(focus)}
                >
                  <circle r={r} />
                  {showLabel && (
                    <text y={r + 11} textAnchor="middle" style={{ fontSize: 11 / Math.max(1, view.k * 0.85) }}>
                      {n.icon ? `${n.icon} ` : ""}
                      {n.label.length > 28 ? n.label.slice(0, 27) + "…" : n.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      )}
    </div>
  );
}

function radius(n: Node) {
  return (n.kind === "database" ? 7 : n.kind === "row" ? 3.5 : 5) + Math.min(8, Math.sqrt(n.degree) * 1.6);
}
