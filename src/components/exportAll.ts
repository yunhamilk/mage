// "Export everything": every page as a Markdown file and every database as a CSV, in folders
// that follow your sidebar. Plain files that any app can open, now and in twenty years.
import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";
import { strToU8, zipSync } from "fflate";
import { notebook } from "../engine/workspace.ts";
import { Computer } from "../lib/compute.ts";
import { download, fileName, toCsv } from "../lib/exporters.ts";
import { today } from "../lib/dates.ts";
import type { PageMeta } from "../lib/types.ts";
import { parseCellRef } from "../lib/sheets.ts";
import { lastCellValue } from "./sheetCells.ts";

let editor: BlockNoteEditor | null = null;

/** Google Sheets cells in text become their last value read (or the cell's name). */
function plainSheetCells(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(plainSheetCells);
  if (!node || typeof node !== "object") return node;
  const o = node as Record<string, unknown>;
  if (o.type === "sheetCell") {
    const p = (o.props ?? {}) as { sheet?: string; gid?: string; cell?: string };
    const c = p.cell ? parseCellRef(p.cell) : null;
    const value = p.sheet && c ? lastCellValue(p.gid ? { id: p.sheet, gid: p.gid } : { id: p.sheet }, c) : null;
    return { type: "text", text: value ?? `[${p.cell || "sheet cell"}]`, styles: {} };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[k] = k === "props" ? v : plainSheetCells(v);
  return out;
}

/** The text typed in a drawing (its `texts` prop), on one line. */
function drawingText(json: string | undefined): string {
  try {
    const v = JSON.parse(json ?? "[]") as { text?: unknown }[];
    return Array.isArray(v) ? v.map((t) => (typeof t?.text === "string" ? t.text.replace(/\s+/g, " ").trim() : "")).filter(Boolean).join(" · ") : "";
  } catch {
    return "";
  }
}

/** A page body as Markdown (some special blocks, like drawings, become a short note). */
export function pageMarkdown(id: string): string {
  const nb = notebook();
  const page = nb.getPage(id);
  editor ??= BlockNoteEditor.create();
  const blocks = (nb.getContent(id) ?? []).map((b) => {
    const t = (b as { type?: string }).type;
    if (t === "drawing") {
      // Typed text in the drawing comes along.
      const typed = drawingText((b as { props?: { texts?: string } }).props?.texts);
      return { type: "paragraph", content: typed ? `[Drawing: ${typed}]` : "[Drawing]" };
    }
    if (t === "task") return { type: "paragraph", content: `[Task: ${nb.getPage(String((b as { props: { rowId: string } }).props.rowId))?.title ?? ""}]` };
    if (t === "button") return { type: "paragraph", content: `[Button: ${String((b as { props: { label?: string } }).props.label ?? "")}]` };
    if (t === "database") return { type: "paragraph", content: `[Database: ${nb.getPage(String((b as { props: { dbId: string } }).props.dbId))?.title ?? ""}]` };
    if (t === "sheet") return { type: "paragraph", content: `[Google Sheet: ${String((b as { props: { url?: string } }).props.url ?? "")}]` };
    return plainSheetCells(b);
  });
  let md = "";
  try {
    md = editor.blocksToMarkdownLossy(blocks as PartialBlock[]);
  } catch {
    md = nb.textOf(id);
  }
  return `# ${page?.title || "Untitled"}\n\n${md}`;
}

export async function exportEverything() {
  const nb = notebook();
  await nb.save();
  const pages = nb.listPages().filter((p) => !p.trashedAt);
  const byParent = new Map<string | null, PageMeta[]>();
  for (const p of pages) byParent.set(p.parentId, [...(byParent.get(p.parentId) ?? []), p]);
  const files: Record<string, Uint8Array> = {};
  const all = Object.fromEntries(pages.map((p) => [p.id, p]));
  const calc = new Computer(all);
  const titleOf = (id: string) => all[id]?.title ?? "";
  const used = new Set<string>();
  const unique = (path: string) => {
    let p = path;
    for (let i = 2; used.has(p.toLowerCase()); i++) p = path.replace(/(\.[a-z]+)?$/, ` ${i}$1`);
    used.add(p.toLowerCase());
    return p;
  };

  const walk = (parentId: string | null, folder: string) => {
    for (const p of byParent.get(parentId) ?? []) {
      const name = fileName(p.title);
      if (p.kind === "database" && p.schema) {
        const rows = (byParent.get(p.id) ?? []).sort((a, b) => a.position - b.position);
        const computed = calc.rows(p.id).sort((a, b) => a.position - b.position);
        files[unique(`${folder}${name}.csv`)] = strToU8(toCsv(computed, calc.schema(p.id), undefined, titleOf));
        // Each row's own page text, next to the CSV.
        for (const r of rows) {
          if (nb.textOf(r.id).trim() || (nb.getContent(r.id) ?? []).length)
            files[unique(`${folder}${name}/${fileName(r.title)}.md`)] = strToU8(pageMarkdown(r.id));
        }
      } else {
        files[unique(`${folder}${name}.md`)] = strToU8(pageMarkdown(p.id));
        if (byParent.get(p.id)?.length) walk(p.id, `${folder}${name}/`);
      }
    }
  };
  walk(null, "");
  for (const name of await nb.storage.listFiles()) {
    if (!name.startsWith("uploads/")) continue;
    const blob = await nb.storage.readFile(name);
    if (blob) files[name] = new Uint8Array(await blob.arrayBuffer());
  }
  files["README.txt"] = strToU8(
    "Exported from Mage.\n\nPages are Markdown (.md) files; databases are spreadsheets (.csv) that open in Excel, Numbers or Google Sheets.\nImages are in uploads/.\nFor a copy you can restore into Mage, use Settings → Download backup instead.\n",
  );
  download(`Mage export ${today()}.zip`, zipSync(files) as BlobPart, "application/zip");
}

/** Prints the current page (choose "Save as PDF" in the print window). */
export function printToPdf() {
  window.print();
}
