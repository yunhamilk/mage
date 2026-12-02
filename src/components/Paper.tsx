// Drawing paper on screen: the lines, grid or dots on a page (PaperLayer), a little page showing a
// paper (PaperThumb), and a row of papers to pick from (PaperGrid). See lib/paper.ts.
import { useId } from "react";
import { Pencil, Plus } from "lucide-react";
import { useFileUrl } from "./FilesValue.tsx";
import { PAGE_H, PAGE_W, gridOffset, inkFor, isBuiltIn, lineYs, type Paper } from "../lib/paper.ts";

/** What's printed on a page, inside its <svg viewBox="0 0 700 990">. */
export function PaperLayer({ paper }: { paper: Paper }) {
  const id = `paper-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const s = paper.spacing;
  const off = gridOffset(paper);
  return (
    <g className="paper" pointerEvents="none">
      {paper.bg && <rect width={PAGE_W} height={PAGE_H} fill={paper.bg} />}
      {paper.image && <PaperPicture url={paper.image} />}
      {paper.pattern === "lines" && (
        <path d={lineYs(paper).map((y) => `M0 ${y}H${PAGE_W}`).join("")} stroke={paper.color} strokeWidth={paper.weight} fill="none" />
      )}
      {(paper.pattern === "grid" || paper.pattern === "dots") && (
        <>
          <defs>
            {/* Each tile has its line or dot in the middle (a tile cuts off what's over its edge). */}
            <pattern id={id} patternUnits="userSpaceOnUse" x={off.x - s / 2} y={off.y - s / 2} width={s} height={s}>
              {paper.pattern === "grid" ? (
                <path d={`M0 ${s / 2}H${s}M${s / 2} 0V${s}`} stroke={paper.color} strokeWidth={paper.weight} fill="none" />
              ) : (
                <circle cx={s / 2} cy={s / 2} r={paper.weight} fill={paper.color} />
              )}
            </pattern>
          </defs>
          <rect y={paper.top} width={PAGE_W} height={PAGE_H - paper.top} fill={`url(#${id})`} />
        </>
      )}
      {paper.margin > 0 && <path d={`M${paper.margin} 0V${PAGE_H}`} stroke={paper.marginColor} strokeWidth={1.2} />}
    </g>
  );
}

function PaperPicture({ url }: { url: string }) {
  const src = useFileUrl(url);
  return src ? <image href={src} width={PAGE_W} height={PAGE_H} preserveAspectRatio="xMidYMid slice" /> : null;
}

/** A small page showing a paper (`crop`: just its top left, so the lines show at a small size). */
export function PaperThumb({ paper, crop, children }: { paper: Paper; crop?: boolean; children?: React.ReactNode }) {
  const [w, h] = crop ? [PAGE_W / 2, PAGE_H / 2] : [PAGE_W, PAGE_H];
  return (
    <svg className="paper-thumb" viewBox={`0 0 ${w} ${h}`} style={{ color: inkFor(paper.bg) || undefined }} aria-hidden>
      <PaperLayer paper={paper} />
      {children}
    </svg>
  );
}

/** Papers to pick from: the one in use is marked; yours (not the built-in ones) can be changed; and a button to make one. */
export function PaperGrid({
  papers,
  chosen,
  onPick,
  onEdit,
  onNew,
}: {
  papers: Paper[];
  chosen: string;
  onPick: (p: Paper) => void;
  onEdit?: (p: Paper) => void;
  onNew?: () => void;
}) {
  return (
    <div className="paper-grid">
      {papers.map((p) => (
        <div key={p.id} className={`paper-choice ${p.id === chosen ? "on" : ""}`}>
          <button className="paper-pick" onClick={() => onPick(p)} aria-pressed={p.id === chosen} title={p.name}>
            <PaperThumb paper={p} crop />
            <span className="paper-name">{p.name}</span>
          </button>
          {onEdit && !isBuiltIn(p.id) && (
            <button className="icon-btn sm paper-edit" title={`Change “${p.name}”`} aria-label={`Change ${p.name}`} onClick={() => onEdit(p)}>
              <Pencil size={12} />
            </button>
          )}
        </div>
      ))}
      {onNew && (
        <button className="paper-new" onClick={onNew}>
          <Plus size={18} />
          <span className="paper-name">Make your own</span>
        </button>
      )}
    </div>
  );
}
