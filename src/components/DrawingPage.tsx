// What's on a drawing's page, drawn: pictures, highlighter, ink and typed text, for the drawing
// window (DrawingEditor.tsx) and for previews in pages and gallery cards.
import { useFileUrl } from "./FilesValue.tsx";
import { PaperLayer } from "./Paper.tsx";
import { baseline, colorOf, strokePath, wrapText, type DrawImage, type DrawText, type PageItems, type Stroke } from "../lib/drawing.ts";
import { PAGE_H, PAGE_W, inkFor, type Paper } from "../lib/paper.ts";

/** Pictures, strokes and typed text (`hideText`: the one being typed in, shown in its typing box instead). */
export function DrawingLayers({
  doc,
  current,
  hideText,
}: {
  doc: Pick<PageItems, "strokes" | "images"> & { texts?: DrawText[] };
  current?: Stroke | null;
  hideText?: string | null;
}) {
  return (
    <>
      {doc.images.map((m) => (
        <SheetImage key={m.id} img={m} />
      ))}
      {/* Highlighter under the ink, so writing stays crisp. */}
      {[false, true].map((ink) =>
        [...doc.strokes, ...(current ? [current] : [])]
          .filter((s) => !s.h === ink)
          .map((s, i) => <path key={`${ink}${i}`} d={strokePath(s)} fill={colorOf(s.c)} opacity={s.h ? 0.45 : 1} />),
      )}
      {(doc.texts ?? [])
        .filter((t) => t.id !== hideText && t.text)
        .map((t) => (
          <SheetText key={t.id} t={t} />
        ))}
    </>
  );
}

function SheetImage({ img }: { img: DrawImage }) {
  const src = useFileUrl(img.url);
  if (!src) return <rect x={img.x} y={img.y} width={img.w} height={img.h} fill="currentColor" opacity={0.06} />;
  return <image href={src} x={img.x} y={img.y} width={img.w} height={img.h} preserveAspectRatio="none" />;
}

let ctx: CanvasRenderingContext2D | null | undefined;
/** How wide text is in the page's font at this size (for wrapping typed text). */
export function textMeasure(size: number): (s: string) => number {
  if (ctx === undefined) ctx = document.createElement("canvas").getContext("2d");
  const family = getComputedStyle(document.documentElement).getPropertyValue("--page-font").trim() || "system-ui, sans-serif";
  return (s) => {
    if (!ctx) return s.length * size * 0.55;
    ctx.font = `${size}px ${family}`;
    return ctx.measureText(s).width;
  };
}

/** Typed text's lines, as they show on the page. */
export const textLines = (t: Pick<DrawText, "text" | "w" | "s">) => wrapText(t.text, t.w, textMeasure(t.s));

function SheetText({ t }: { t: DrawText }) {
  return (
    <text className="dw-svg-text" fontSize={t.s} fill={colorOf(t.c)}>
      {textLines(t).map((line, i) => (
        <tspan key={i} x={t.x} y={t.y + baseline(t, i)}>
          {line || " "}
        </tspan>
      ))}
    </text>
  );
}

/** One page with its paper and what's on it, for previews. */
export function PagePreview({ items, paper, className }: { items: PageItems; paper: Paper; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} style={{ color: inkFor(paper.bg) || undefined }} aria-hidden>
      <PaperLayer paper={paper} />
      <DrawingLayers doc={items} />
    </svg>
  );
}
