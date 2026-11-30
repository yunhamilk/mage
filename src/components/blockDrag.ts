// Moving blocks out of a page: drag a block by its ⠿ handle and drop it on
//   - a database in the page: a Files & media cell (pictures, videos, audio, files go in it), a row
//     or card (the block moves into that row's page), a board column (a new row in that column), or
//     anywhere else on the database (a new row);
//   - a page or database in the sidebar: the block moves into that page, or becomes a new row.
// Or use ⠿ → Move to… to pick any page, database or row.
//
// A move is one step for undo: ⌘Z in the page brings the block back and takes it out of where it
// went; ⌘⇧Z moves it again.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { SideMenuExtension } from "@blocknote/core/extensions";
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
  /** Into a page (a database row's page too). */
  | { kind: "page"; pageId: string }
  /** Into a Files & media cell. */
  | { kind: "files"; rowId: string; propId: string }
  /** A new row in a database. */
  | { kind: "new"; dbId: string; props?: Record<string, PropertyValue> };

const firstFilesColumn = (db: PageMeta | undefined) => db?.schema?.properties.find((p) => p.type === "files")?.id ?? null;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isEmptyLine = (b: unknown) => {
  const o = b as MovedBlock;
  return o?.type === "paragraph" && (!Array.isArray(o.content) || o.content.length === 0) && !o.children?.length;
};

/** Block ids already in a page (at any depth). */
function idsIn(content: unknown[], out = new Set<string>()): Set<string> {
  for (const b of content as MovedBlock[]) {
    if (b?.id) out.add(b.id);
    if (b?.children?.length) idsIn(b.children, out);
  }
  return out;
}

/** A copy of a block with new ids (its children too), for a page that already has its id. */
function withNewIds(b: MovedBlock): MovedBlock {
  return { ...b, id: crypto.randomUUID(), children: (b.children ?? []).map((c) => withNewIds(c as MovedBlock)) };
}

/** Puts blocks at the end of a page. Returns how to take them out again (if they're unchanged). */
function appendToPage(pageId: string, moved: MovedBlock[]): { undo: () => void } {
  const nb = notebook();
  const content = nb.getContent(pageId) ?? [];
  const taken = idsIn(content);
  const blocks = moved.map((b) => (taken.has(b.id) || (b.children?.length && [...idsIn(b.children)].some((id) => taken.has(id))) ? withNewIds(b) : b));
  // A new page starts with one empty line; put the blocks in its place.
  const kept = content.length === 1 && isEmptyLine(content[0]) ? [] : content;
  nb.setContent(pageId, [...kept, ...blocks]);
  return {
    undo() {
      const now = (nb.getContent(pageId) ?? []) as MovedBlock[];
      const ids = new Set(blocks.map((b) => b.id));
      // Only blocks still exactly as they were moved go back (edits made there since are kept).
      const next = now.filter((b) => !(ids.has(b.id) && same(b, blocks.find((x) => x.id === b.id))));
      if (next.length !== now.length) nb.setContent(pageId, next);
    },
  };
}

function addFiles(rowId: string, propId: string, entries: string[]): { undo: () => void } {
  const store = useStore.getState();
  const row = store.pages[rowId];
  const cur = row?.props?.[propId];
  const list = Array.isArray(cur) ? cur.map(String) : [];
  store.update(rowId, { props: { ...row?.props, [propId]: [...list, ...entries] } });
  return {
    undo() {
      const r = useStore.getState().pages[rowId];
      const now = Array.isArray(r?.props?.[propId]) ? (r!.props[propId] as unknown[]).map(String) : [];
      const left = [...now];
      for (const e of entries) {
        const i = left.lastIndexOf(e);
        if (i >= 0) left.splice(i, 1);
      }
      if (left.length !== now.length) useStore.getState().update(rowId, { props: { ...r!.props, [propId]: left.length ? left : null } });
    },
  };
}

interface Applied {
  undo: () => void;
  redo: () => void;
}

/** Does the move. Returns how to undo and redo it, or null when it can't be done (and says why). */
function apply(blocks: MovedBlock[], target: DropTarget, fromPage: string | null): { applied: Applied; message: string; open: string } | null {
  const { pages } = useStore.getState();
  const page = target.kind === "page" ? pages[target.pageId] : target.kind === "files" ? pages[target.rowId] : undefined;
  const parent = page?.parentId ? pages[page.parentId] : undefined;
  const db = target.kind === "new" ? pages[target.dbId] : parent?.kind === "database" ? parent : undefined;
  if (page && page.id === fromPage) return null; // already there
  if (blocks.some((b) => b.type === "database" && (b.props?.dbId === db?.id || b.props?.dbId === page?.id))) {
    notify({ title: "A database can't go inside itself." }, { inAppOnly: true });
    return null;
  }
  const files = blocks.map(asFileValue);
  const onlyFiles = files.every((f) => f !== null);
  const simple = !!db?.schema?.simpleRows;
  const filesColumn = target.kind === "files" ? target.propId : firstFilesColumn(db);
  // Rows of a "rows without pages" database can only take files, into a Files & media column.
  const intoFiles = target.kind === "files" || simple;
  if (intoFiles && (!onlyFiles || !filesColumn)) {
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
    return null;
  }

  const put = (rowId: string) =>
    intoFiles ? addFiles(rowId, filesColumn!, files as string[]) : appendToPage(rowId, blocks);

  if (target.kind === "new") {
    if (!db) return null;
    const store = useStore.getState();
    let row = createRowIn(db.id, target.props ?? {}, titleFor(blocks));
    let placed = put(row.id);
    const snapshot = () => ({ title: useStore.getState().pages[row.id]?.title, content: notebook().getContent(row.id) });
    let made = snapshot();
    return {
      message: `Added to ${displayTitle(db)} as a new row`,
      open: simple ? db.id : row.id,
      applied: {
        undo() {
          // The new row goes too, unless it's been changed since.
          if (same(snapshot(), made)) void store.trash(row.id);
          else placed.undo();
        },
        redo() {
          row = createRowIn(db.id, target.props ?? {}, titleFor(blocks));
          placed = put(row.id);
          made = snapshot();
        },
      },
    };
  }
  const rowId = target.kind === "page" ? target.pageId : target.rowId;
  let placed = put(rowId);
  return {
    message: `Moved into ${displayTitle(useStore.getState().pages[rowId])}`,
    open: simple && db ? db.id : rowId,
    applied: {
      undo: () => placed.undo(),
      redo: () => {
        placed = put(rowId);
      },
    },
  };
}

// ----- undo and redo, together with the page's own -----

interface Move {
  ids: string[];
  applied: Applied;
  /** Whether the blocks are out of the page (and in their new place). */
  out: boolean;
}
const moves = new WeakMap<AnyEditor, Move[]>();
// Redo also takes the blocks out of the page again; only then is the move done again (and not when
// the blocks are deleted some other way).
let redoKeyAt = 0;
if (typeof window !== "undefined")
  window.addEventListener(
    "keydown",
    (e) => {
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && ((k === "z" && e.shiftKey) || k === "y")) redoKeyAt = Date.now();
    },
    true,
  );

function track(editor: AnyEditor, move: Move) {
  let list = moves.get(editor);
  if (!list) {
    list = [];
    moves.set(editor, list);
    editor.onChange(() => {
      for (const m of [...list!]) {
        const present = m.ids.filter((id) => editor.getBlock(id)).length;
        if (m.out && present === m.ids.length) {
          // ⌘Z brought the blocks back into the page.
          m.out = false;
          m.applied.undo();
        } else if (!m.out && present === 0 && Date.now() - redoKeyAt < 1500) {
          m.out = true;
          m.applied.redo();
        }
      }
    });
  }
  list.push(move);
  if (list.length > 30) list.shift();
}

/** Moves the dragged (or chosen) blocks to a page, database row or new row. Returns whether they moved. */
export function moveBlocksInto(d: BlockDrag, target: DropTarget): boolean {
  const blocks = blocksOf(d);
  if (!blocks.length) return false;
  const done = apply(blocks, target, d.pageId);
  if (!done) return false;
  // Leave the cursor on the line before the moved blocks (otherwise the editor selects what's next).
  const before = d.editor.getPrevBlock(blocks[0].id) ?? d.editor.getNextBlock(blocks[blocks.length - 1].id);
  track(d.editor, { ids: blocks.map((b) => b.id), applied: done.applied, out: true });
  d.editor.removeBlocks(blocks.map((b) => b.id));
  try {
    if (before && Array.isArray(before.content)) d.editor.setTextCursorPosition(before.id, "end");
  } catch {
    /* not a text block */
  }
  notify({ title: done.message, body: "Click to open it. ⌘Z in this page puts it back.", pageId: done.open }, { inAppOnly: true });
  return true;
}

// ---------- drop zones ----------
//
// A database (DatabaseView) or the sidebar registers itself with useBlockDropZone and says what's
// under the pointer. One listener on the whole window, in front of everything else, handles a block
// dropped on a zone: the page editor (BlockNote) would otherwise act on it first, moving the block
// within the page, or treating a drop outside the page as moving it out.

export type Resolve = (under: Element, d: BlockDrag) => { target: DropTarget; el: HTMLElement; label?: string } | null;

const zones = new Map<HTMLElement, { current: Resolve }>();
let lit: HTMLElement | null = null;
function light(el: HTMLElement | null, label?: string) {
  if (lit === el) return;
  lit?.classList.remove("block-drop");
  if (lit) delete lit.dataset.dropLabel;
  lit = el;
  if (el) {
    el.classList.add("block-drop");
    if (label) el.dataset.dropLabel = label;
  }
}

function hitAt(e: DragEvent) {
  const d = drag;
  if (!d || !(e.target instanceof Element)) return null;
  for (let n: Element | null = e.target; n; n = n.parentElement) {
    const zone = zones.get(n as HTMLElement);
    if (zone) return { d, hit: zone.current(e.target, d) };
  }
  return null;
}

/**
 * The page editor forgets its drag when the browser says the drag ended; since the drop was ours,
 * make sure of it now (a drag it still remembered would be dropped again by the next drag).
 */
function finishEditorDrag(editor: AnyEditor) {
  try {
    editor.getExtension(SideMenuExtension)?.blockDragEnd();
  } catch {
    /* already ended */
  }
  try {
    editor.prosemirrorView.dragging = null;
  } catch {
    /* editor gone */
  }
}

let installed = false;
function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener(
    "dragover",
    (e) => {
      const f = hitAt(e);
      if (!f?.hit) return light(null);
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      light(f.hit.el, f.hit.label);
    },
    true,
  );
  window.addEventListener(
    "drop",
    (e) => {
      const f = hitAt(e);
      light(null);
      if (!f?.hit) return;
      e.preventDefault();
      e.stopPropagation();
      moveBlocksInto(f.d, f.hit.target);
      finishEditorDrag(f.d.editor);
      endBlockDrag();
    },
    true,
  );
  window.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) light(null); // left the window
  });
  listeners.add(() => {
    if (!drag) light(null);
  });
}

/** Makes an element a place to drop blocks. `resolve` says what's under the pointer and what to light up. */
export function useBlockDropZone(resolve: Resolve) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [holder] = useState(() => ({ current: resolve }));
  holder.current = resolve;
  useEffect(() => {
    if (!el) return;
    install();
    zones.set(el, holder);
    return () => {
      zones.delete(el);
      if (lit && el.contains(lit)) light(null);
    };
  }, [el, holder]);
  return setEl;
}

// ---------- ⠿ → Move to… ----------

type MoveToRequest = BlockDrag | null;
let moveTo: MoveToRequest = null;
const moveToListeners = new Set<() => void>();
/** Opens the Move to… window for these blocks. */
export function askMoveTo(req: BlockDrag) {
  moveTo = req;
  moveToListeners.forEach((l) => l());
}
export function closeMoveTo() {
  moveTo = null;
  moveToListeners.forEach((l) => l());
}
export function useMoveToRequest(): MoveToRequest {
  return useSyncExternalStore(
    (cb) => {
      moveToListeners.add(cb);
      return () => moveToListeners.delete(cb);
    },
    () => moveTo,
  );
}
