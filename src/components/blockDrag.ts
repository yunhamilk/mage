// Moving blocks from a page into a database: drag a block by its ⠿ handle and drop it on
//   - a row or card: the block moves into that row's page (pictures, drawings, anything);
//   - a Files & media cell: pictures, videos, audio and files are added to that cell;
//   - anywhere else on the database: it becomes a new row.
// The editor (Editor.tsx) says which blocks are being dragged; database views ask useBlockDrop.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { notebook } from "../engine/workspace.ts";
import { useStore, displayTitle } from "../store.ts";
import { createRowIn } from "./useDatabase.ts";
import { notify } from "../lib/notify.ts";
import { asFileValue, titleFor, type MovedBlock } from "../lib/blockMove.ts";
import type { PageMeta, PropertyValue } from "../lib/types.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEditor = BlockNoteEditor<any, any, any>;

export interface BlockDrag {
  editor: AnyEditor;
  ids: string[];
  /** The page the blocks are in. */
  pageId: string | null;
}

let drag: BlockDrag | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function startBlockDrag(d: BlockDrag) {
  drag = d;
  changed();
}
export function endBlockDrag() {
  if (!drag) return;
  drag = null;
  changed();
}
export const currentBlockDrag = () => drag;

/** Whether a block is being dragged right now. */
export function useBlockDragging(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => drag !== null,
  );
}

// ---------- what's being moved ----------

function blocksOf(d: BlockDrag): MovedBlock[] {
  return d.ids.map((id) => d.editor.getBlock(id) as MovedBlock | undefined).filter((b): b is MovedBlock => !!b);
}

/** Every dragged block is a picture, video, audio or file. */
export const allFiles = (d: BlockDrag) => {
  const blocks = blocksOf(d);
  return blocks.length > 0 && blocks.every((b) => asFileValue(b) !== null);
};

// ---------- moving ----------

export type DropTarget =
  | { kind: "row"; rowId: string }
  | { kind: "files"; rowId: string; propId: string }
  | { kind: "new"; dbId: string; props?: Record<string, PropertyValue> };

function firstFilesColumn(db: PageMeta | undefined): string | null {
  return db?.schema?.properties.find((p) => p.type === "files")?.id ?? null;
}

function addFiles(row: PageMeta, propId: string, entries: string[]) {
  const cur = row.props?.[propId];
  const list = Array.isArray(cur) ? cur.map(String) : [];
  useStore.getState().update(row.id, { props: { ...row.props, [propId]: [...list, ...entries] } });
}

function appendToPage(rowId: string, blocks: MovedBlock[]) {
  const nb = notebook();
  const content = nb.getContent(rowId) ?? [];
  // A new page starts with one empty line; put the blocks in its place.
  const isEmptyLine = (b: unknown) => {
    const o = b as MovedBlock;
    return o?.type === "paragraph" && (!Array.isArray(o.content) || o.content.length === 0) && !o.children?.length;
  };
  const kept = content.length === 1 && isEmptyLine(content[0]) ? [] : content;
  nb.setContent(rowId, [...kept, ...blocks]);
}

/** Moves the dragged blocks into a database row (or a new row). Returns whether anything moved. */
export function moveBlocksInto(d: BlockDrag, target: DropTarget): boolean {
  const blocks = blocksOf(d);
  if (!blocks.length) return false;
  const { pages } = useStore.getState();
  const dbId = target.kind === "new" ? target.dbId : pages[target.rowId]?.parentId;
  const db = dbId ? pages[dbId] : undefined;
  if (!db) return false;
  if (blocks.some((b) => b.type === "database" && b.props?.dbId === db.id)) {
    notify({ title: "A database can't go inside itself." }, { inAppOnly: true });
    return false;
  }
  const files = blocks.map(asFileValue);
  const onlyFiles = files.every((f) => f !== null);
  const simple = !!db.schema?.simpleRows;
  const filesColumn = target.kind === "files" ? target.propId : firstFilesColumn(db);
  // Rows of a "rows without pages" database can only take files, into a Files & media column.
  const useFiles = target.kind === "files" || simple;
  if (useFiles && (!onlyFiles || !filesColumn)) {
    notify(
      {
        title: simple ? "Rows in this database don't have pages" : "Only pictures and files go in that column",
        body: simple
          ? filesColumn
            ? "Pictures, videos, audio and files can go in; other blocks can't."
            : "Add a Files & media column to put pictures and files in it."
          : undefined,
      },
      { inAppOnly: true },
    );
    return false;
  }

  let row: PageMeta | undefined;
  if (target.kind === "new") {
    row = createRowIn(db.id, target.props ?? {}, titleFor(blocks));
  } else {
    row = pages[target.rowId];
    if (row?.id === d.pageId) return false; // already there
  }
  if (!row) return false;

  if (useFiles) addFiles(useStore.getState().pages[row.id] ?? row, filesColumn!, files as string[]);
  else appendToPage(row.id, blocks);
  // Leave the cursor on the line before the moved blocks (otherwise the editor selects the database).
  const before = d.editor.getPrevBlock(blocks[0].id) ?? d.editor.getNextBlock(blocks[blocks.length - 1].id);
  d.editor.removeBlocks(blocks.map((b) => b.id));
  try {
    if (before && Array.isArray(before.content)) d.editor.setTextCursorPosition(before.id, "end");
  } catch {
    /* not a text block */
  }
  notify(
    {
      title: target.kind === "new" ? `Added to ${displayTitle(db)} as a new row` : `Moved into ${displayTitle(row)}`,
      body: useFiles ? "In its Files & media column. Click to open it." : "Click to open it.",
      pageId: simple ? db.id : row.id,
    },
    { inAppOnly: true },
  );
  return true;
}

// ---------- the drop zone (a whole database) ----------
//
// It listens to the browser directly (not through React): React hears events only after they reach
// the top of the app, but the page editor around a database shown in a page acts on drops before
// that. `resolve` says what's under the pointer (a Files & media cell, a row or card, a board column,
// or the database itself) and which element to light up.

export type Resolve = (under: Element, d: BlockDrag) => { target: DropTarget; el: HTMLElement; label?: string } | null;

export function useBlockDropZone(resolve: Resolve) {
  const latest = useRef(resolve);
  latest.current = resolve;
  const [zone, setZone] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!zone) return;
    let lit: HTMLElement | null = null;
    const light = (el: HTMLElement | null, label?: string) => {
      if (lit === el) return;
      lit?.classList.remove("block-drop");
      if (lit) delete lit.dataset.dropLabel;
      lit = el;
      if (el) {
        el.classList.add("block-drop");
        if (label) el.dataset.dropLabel = label;
      }
    };
    const find = (e: DragEvent) => {
      const d = currentBlockDrag();
      const under = e.target instanceof Element ? e.target : null;
      return d && under ? { d, hit: latest.current(under, d) } : null;
    };
    const onOver = (e: DragEvent) => {
      const f = find(e);
      if (!f) return;
      // The page editor would otherwise show where the block would go in the page.
      e.stopPropagation();
      if (!f.hit) return light(null);
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      light(f.hit.el, f.hit.label);
    };
    const onLeave = (e: DragEvent) => {
      if (!zone.contains(e.relatedTarget as Node | null)) light(null);
    };
    const onDrop = (e: DragEvent) => {
      const f = find(e);
      if (!f) return;
      e.stopPropagation(); // keeps the page editor from also moving the block within the page
      light(null);
      if (!f.hit) return;
      e.preventDefault();
      moveBlocksInto(f.d, f.hit.target);
    };
    const off = () => light(null);
    zone.addEventListener("dragover", onOver);
    zone.addEventListener("dragleave", onLeave);
    zone.addEventListener("drop", onDrop);
    listeners.add(off);
    return () => {
      light(null);
      zone.removeEventListener("dragover", onOver);
      zone.removeEventListener("dragleave", onLeave);
      zone.removeEventListener("drop", onDrop);
      listeners.delete(off);
    };
  }, [zone]);
  return setZone;
}
