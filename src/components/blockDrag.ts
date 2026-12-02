// Moving blocks out of a page: drag a block by its ⠿ handle and drop it on
//   - a database in the page: a Files & media cell (pictures, videos, audio, files go in it), a row
//     or card (the block moves into that row's page), a board column (a new row in that column), or
//     anywhere else on the database (a new row);
//   - a page or database in the sidebar: the block moves into that page, or becomes a new row.
//     Hold it there a moment and that page opens instead, so it can go anywhere in it: between its
//     lines, or on a database in it.
// Or use ⠿ → Move to… to pick any page, database or row.
//
// A move is one step for undo: ⌘Z in the page brings the block back and takes it out of where it
// went; ⌘⇧Z moves it again. When the page it came from has closed (another page was opened while
// dragging), ⌘Z in the page it went to puts it back, as does Undo in the message.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { BlockNoteEditor, PartialBlock } from "@blocknote/core";
import { SideMenuExtension } from "@blocknote/core/extensions";
import { notebook } from "../engine/workspace.ts";
import { useStore, displayTitle } from "../store.ts";
import { createRowIn } from "./useDatabase.ts";
import { notify, useToasts } from "../lib/notify.ts";
import { asFileValue, findBlocks, putBlocks, takeBlocks, titleFor, type MovedBlock, type Spot } from "../lib/blockMove.ts";
import type { PageMeta, PropertyValue } from "../lib/types.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEditor = BlockNoteEditor<any, any, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asBlocks = (b: MovedBlock[]) => b as unknown as PartialBlock<any, any, any>[];

export interface BlockDrag {
  editor: AnyEditor;
  ids: string[];
  /** The page the blocks are in. */
  pageId: string | null;
}

let drag: BlockDrag | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
/** When the browser last said a drag is going on. */
let lastDragEvent = 0;

export function startBlockDrag(d: BlockDrag) {
  drag = d;
  lastDragEvent = Date.now();
  install();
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

// ---------- the pages open on screen ----------

const shown = new Map<AnyEditor, string>();
/** Editor.tsx: this editor is showing this page. Returns how to say it's gone. */
export function editorShown(editor: AnyEditor, pageId: string) {
  shown.set(editor, pageId);
  return () => {
    shown.delete(editor);
  };
}
function editorFor(pageId: string | null): AnyEditor | null {
  for (const [e, p] of shown) if (p === pageId) return e;
  return null;
}
/** The editor the dragged blocks are in: the one they were dragged from, or (if that page was closed and opened again) its new one. */
function sourceEditor(d: BlockDrag): AnyEditor | null {
  if (shown.has(d.editor)) return d.editor;
  const e = editorFor(d.pageId);
  return e && d.ids.every((id) => e.getBlock(id)) ? e : null;
}

// ---------- what's being moved ----------

function blocksOf(d: BlockDrag): MovedBlock[] {
  const ed = sourceEditor(d);
  if (ed) return d.ids.map((id) => ed.getBlock(id) as MovedBlock | undefined).filter((b): b is MovedBlock => !!b);
  // Their page has closed: the blocks as it saved them.
  const found = d.pageId ? findBlocks((notebook().getContent(d.pageId) ?? []) as MovedBlock[], d.ids) : [];
  return JSON.parse(JSON.stringify(found)) as MovedBlock[];
}

/** Every dragged block is a picture, video, audio or file. */
export const allFiles = (d: BlockDrag) => {
  const blocks = blocksOf(d);
  return blocks.length > 0 && blocks.every((b) => asFileValue(b) !== null);
};

// ---------- changing pages, whether open or not ----------
// An open page is changed through its editor (its saved copy would be overwritten by the editor's
// next save); a closed one through its saved copy.

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isEmptyLine = (b: unknown) => {
  const o = b as MovedBlock;
  return o?.type === "paragraph" && (!Array.isArray(o.content) || o.content.length === 0) && !o.children?.length;
};

/** Block ids in a page (at any depth). */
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
/** The blocks, with new ids for any whose id (or a child's) the page already has. */
function fresh(blocks: MovedBlock[], content: unknown[]): MovedBlock[] {
  const taken = idsIn(content);
  return blocks.map((b) => ([...idsIn([b])].some((id) => taken.has(id)) ? withNewIds(b) : b));
}

/** Puts blocks at the end of a page. Returns how to take them out again (if they're unchanged). */
function appendToPage(pageId: string, moved: MovedBlock[]): { undo: () => void } {
  const ed = editorFor(pageId);
  const content = (ed ? ed.document : notebook().getContent(pageId) ?? []) as MovedBlock[];
  const blocks = fresh(moved, content);
  const last = content[content.length - 1];
  if (ed) {
    // A new page has just one empty line: the blocks take its place. Otherwise they go before the
    // empty line at the end, if there is one.
    if (content.length === 1 && isEmptyLine(last)) ed.replaceBlocks([last.id], asBlocks(blocks));
    else ed.insertBlocks(asBlocks(blocks), last.id, isEmptyLine(last) ? "before" : "after");
  } else {
    const kept = content.length === 1 && isEmptyLine(last) ? [] : content;
    const end = kept.length && isEmptyLine(kept[kept.length - 1]) ? kept.length - 1 : kept.length;
    notebook().setContent(pageId, [...kept.slice(0, end), ...blocks, ...kept.slice(end)]);
  }
  const placed = ed ? blocks.map((b) => ed.getBlock(b.id) as MovedBlock | undefined).filter((b): b is MovedBlock => !!b) : blocks;
  return { undo: () => removeIfUnchanged(pageId, placed) };
}

/** Takes blocks back out of a page, unless they've been changed there since (edits are kept). */
function removeIfUnchanged(pageId: string, blocks: MovedBlock[]) {
  const unchanged = (b: MovedBlock | undefined) => !!b && same(b, blocks.find((x) => x.id === b.id));
  const ed = editorFor(pageId);
  if (ed) {
    const ids = blocks.map((b) => b.id).filter((id) => unchanged(ed.getBlock(id) as MovedBlock | undefined));
    if (ids.length) ed.removeBlocks(ids);
    return;
  }
  const nb = notebook();
  const now = (nb.getContent(pageId) ?? []) as MovedBlock[];
  const next = now.filter((b) => !unchanged(b));
  if (next.length !== now.length) nb.setContent(pageId, next);
}

/** Takes blocks out of a page. Returns how to put them back where they were. */
function takeFromPage(pageId: string, ids: string[]): { putBack: () => void } {
  const ed = editorFor(pageId);
  const content = (ed ? ed.document : notebook().getContent(pageId) ?? []) as MovedBlock[];
  const out = takeBlocks(content, ids);
  if (out.blocks.length) {
    if (ed) ed.removeBlocks(out.blocks.map((b) => b.id));
    else notebook().setContent(pageId, out.content);
  }
  return { putBack: () => putBack(pageId, out.blocks, out.spots) };
}

function putBack(pageId: string, blocks: MovedBlock[], spots: Spot[]) {
  const ed = editorFor(pageId);
  if (!ed) {
    const nb = notebook();
    nb.setContent(pageId, putBlocks((nb.getContent(pageId) ?? []) as MovedBlock[], blocks, spots));
    return;
  }
  ed.transact(() => {
    blocks.forEach((b, i) => {
      const s = spots[i];
      if (!s || ed.getBlock(b.id)) return;
      if (s.prevId && ed.getBlock(s.prevId)) ed.insertBlocks(asBlocks([b]), s.prevId, "after");
      else if (s.nextId && ed.getBlock(s.nextId)) ed.insertBlocks(asBlocks([b]), s.nextId, "before");
      else {
        const parent = s.parentId ? ed.getBlock(s.parentId) : undefined;
        const list = (parent ? parent.children : ed.document) as MovedBlock[];
        if (list.length) ed.insertBlocks(asBlocks([b]), list[Math.min(s.index, list.length - 1)].id, s.index < list.length ? "before" : "after");
        else if (parent) ed.updateBlock(parent, { children: asBlocks([b]) });
      }
    });
  });
}

/**
 * A database block moving to another page takes its database along: it becomes that page's own
 * database (not a linked view of one belonging to the old page). Returns how to undo it.
 */
function rehome(blocks: MovedBlock[], from: string | null, to: string): () => void {
  const { pages, update } = useStore.getState();
  const moved: string[] = [];
  const walk = (list: MovedBlock[]) =>
    list.forEach((b) => {
      const dbId = b.type === "database" ? b.props?.dbId : null;
      if (typeof dbId === "string" && from && from !== to && pages[dbId]?.parentId === from) {
        update(dbId, { parentId: to });
        moved.push(dbId);
      }
      if (b.children?.length) walk(b.children as MovedBlock[]);
    });
  walk(blocks);
  return () => moved.forEach((id) => useStore.getState().pages[id]?.parentId === to && useStore.getState().update(id, { parentId: from }));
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

// ---------- moving into a page or database ----------

export type DropTarget =
  /** Into a page (a database row's page too). */
  | { kind: "page"; pageId: string }
  /** Into a Files & media cell. */
  | { kind: "files"; rowId: string; propId: string }
  /** A new row in a database. */
  | { kind: "new"; dbId: string; props?: Record<string, PropertyValue> };

interface Applied {
  undo: () => void;
  redo: () => void;
}

const firstFilesColumn = (db: PageMeta | undefined) => db?.schema?.properties.find((p) => p.type === "files")?.id ?? null;

/** Whether one of the blocks is a database that would end up inside itself (in one of its rows, say). */
function intoItself(blocks: MovedBlock[], pageId: string | undefined, dbId?: string) {
  const parent = pageId ? useStore.getState().pages[pageId]?.parentId : undefined;
  const bad = blocks.some((b) => b.type === "database" && [dbId, pageId, parent].includes(b.props?.dbId as string));
  if (bad) notify({ title: "A database can't go inside itself." }, { inAppOnly: true });
  return bad;
}

/** Does the move. Returns how to undo and redo it, or null when it can't be done (and says why). */
function apply(blocks: MovedBlock[], target: DropTarget, fromPage: string | null): { applied: Applied; message: string; open: string } | null {
  const { pages } = useStore.getState();
  const page = target.kind === "page" ? pages[target.pageId] : target.kind === "files" ? pages[target.rowId] : undefined;
  const parent = page?.parentId ? pages[page.parentId] : undefined;
  const db = target.kind === "new" ? pages[target.dbId] : parent?.kind === "database" ? parent : undefined;
  if (page && page.id === fromPage) return null; // already there
  if (intoItself(blocks, page?.id, db?.id)) return null;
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

  const put = (rowId: string) => {
    if (intoFiles) return addFiles(rowId, filesColumn!, files as string[]);
    const placed = appendToPage(rowId, blocks);
    const back = rehome(blocks, fromPage, rowId);
    return { undo: () => (placed.undo(), back()) };
  };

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
          if (same(snapshot(), made)) {
            placed.undo();
            void store.trash(row.id);
          } else placed.undo();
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
  /** Whether the move is done (not undone). */
  done: boolean;
  /** "gone": tracked in the page the blocks left; "here": in the page they went to. */
  doneWhen: "gone" | "here";
}
const moves = new WeakMap<AnyEditor, Move[]>();
// ⌘Z and ⌘⇧Z are told apart from the blocks just being deleted or pasted some other way.
let undoKeyAt = 0;
let redoKeyAt = 0;
const recently = (t: number) => Date.now() - t < 1500;

function track(editor: AnyEditor, move: Move) {
  let list = moves.get(editor);
  if (!list) {
    list = [];
    moves.set(editor, list);
    editor.onChange(() => {
      for (const m of [...list!]) {
        const present = m.ids.filter((id) => editor.getBlock(id)).length;
        const all = present === m.ids.length;
        const none = present === 0;
        if (m.done && (m.doneWhen === "gone" ? all : none && recently(undoKeyAt))) {
          // ⌘Z brought the blocks back into the page they left, or took them out of where they went.
          m.done = false;
          m.applied.undo();
        } else if (!m.done && (m.doneWhen === "gone" ? none : all) && recently(redoKeyAt)) {
          m.done = true;
          m.applied.redo();
        }
      }
    });
  }
  list.push(move);
  if (list.length > 30) list.shift();
}

// A move out of a page that has closed: ⌘Z (when you're not typing somewhere) or the message's Undo.
let lastMove: { undo: () => void; redo: () => void; done: boolean; where: string } | null = null;
const typingIn = (el: Element | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

if (typeof window !== "undefined")
  window.addEventListener(
    "keydown",
    (e) => {
      const k = e.key.toLowerCase();
      if (!(e.metaKey || e.ctrlKey) || (k !== "z" && k !== "y")) return;
      const redo = (k === "z" && e.shiftKey) || k === "y";
      if (redo) redoKeyAt = Date.now();
      else undoKeyAt = Date.now();
      const m = lastMove;
      if (!m || typingIn(document.activeElement) || location.hash !== m.where || m.done === redo) return;
      e.preventDefault();
      if (redo) m.redo();
      else m.undo();
    },
    true,
  );

function offerUndo(applied: Applied, title: string, open: string, from: string) {
  let toast = "";
  const m = {
    done: true,
    where: location.hash,
    undo() {
      if (!m.done) return;
      m.done = false;
      applied.undo();
      useToasts.getState().dismiss(toast);
      notify({ title: `Put back in ${from}` }, { inAppOnly: true });
    },
    redo() {
      if (m.done) return;
      m.done = true;
      applied.redo();
    },
  };
  lastMove = m;
  toast = notify(
    { title, body: `Taken out of ${from}. Click to open it.`, pageId: open, action: { label: "Undo", run: () => m.undo() } },
    { inAppOnly: true },
  );
}

function titleOf(pageId: string | null) {
  const p = pageId ? useStore.getState().pages[pageId] : undefined;
  return p ? displayTitle(p) : "its page";
}

/** Moves the dragged (or chosen) blocks to a page, database row or new row. Returns whether they moved. */
export function moveBlocksInto(d: BlockDrag, target: DropTarget): boolean {
  const blocks = blocksOf(d);
  if (!blocks.length) return false;
  const done = apply(blocks, target, d.pageId);
  if (!done) return false;
  const ids = blocks.map((b) => b.id);
  const ed = sourceEditor(d);
  if (ed) {
    // Leave the cursor on the line before the moved blocks (otherwise the editor selects what's next).
    const before = ed.getPrevBlock(ids[0]) ?? ed.getNextBlock(ids[ids.length - 1]);
    track(ed, { ids, applied: done.applied, done: true, doneWhen: "gone" });
    ed.removeBlocks(ids);
    try {
      if (before && Array.isArray(before.content)) ed.setTextCursorPosition(before.id, "end");
      ed.focus(); // so ⌘Z right away goes to this page
    } catch {
      /* not a text block */
    }
    notify({ title: done.message, body: "Click to open it. ⌘Z in this page puts it back.", pageId: done.open }, { inAppOnly: true });
    return true;
  }
  // The page they came from has closed (another page was opened while dragging): take them out of
  // its saved copy.
  const from = d.pageId!;
  let out = takeFromPage(from, ids);
  offerUndo(
    {
      undo: () => (done.applied.undo(), out.putBack()),
      redo: () => {
        out = takeFromPage(from, ids);
        done.applied.redo();
      },
    },
    done.message,
    done.open,
    titleOf(from),
  );
  return true;
}

// ---------- moving between the lines of another page ----------

/** A place between two blocks of an open page. */
export interface EditorSpot {
  kind: "editor";
  editor: AnyEditor;
  refId: string;
  place: "before" | "after";
}

/** Puts the cursor by moved blocks, in the page, so ⌘Z there undoes the move. */
function settle(ed: AnyEditor, ids: string[]) {
  try {
    const last = ed.getBlock(ids[ids.length - 1]);
    const next = ed.getNextBlock(ids[ids.length - 1]);
    if (last && Array.isArray(last.content)) ed.setTextCursorPosition(last.id, "end");
    else if (next && Array.isArray(next.content)) ed.setTextCursorPosition(next.id, "start");
    ed.focus();
  } catch {
    /* the page closed */
  }
}

function moveIntoEditor(d: BlockDrag, spot: EditorSpot) {
  const to = spot.editor;
  const toPage = shown.get(to);
  if (!toPage) return;
  // The page they came from, opened again: an ordinary move within it.
  if (toPage === d.pageId && d.ids.every((id) => to.getBlock(id))) {
    for (let b = to.getBlock(spot.refId); b; b = to.getParentBlock(b.id)) if (d.ids.includes(b.id)) return; // onto itself
    to.transact(() => {
      const blocks = d.ids.map((id) => to.getBlock(id)!);
      to.removeBlocks(d.ids);
      to.insertBlocks(blocks, spot.refId, spot.place);
    });
    settle(to, d.ids);
    return;
  }
  if (toPage === d.pageId) return;
  const blocks = blocksOf(d);
  if (!blocks.length || !d.pageId || intoItself(blocks, toPage)) return;
  const from = d.pageId;
  const ids = blocks.map((b) => b.id);
  const placed = fresh(blocks, to.document);
  to.insertBlocks(asBlocks(placed), spot.refId, spot.place);
  let out = takeFromPage(from, ids);
  let back = rehome(blocks, from, toPage);
  // ⌘Z here takes them out of this page, which puts them back in the page they came from.
  track(to, {
    ids: placed.map((b) => b.id),
    done: true,
    doneWhen: "here",
    applied: {
      undo: () => (out.putBack(), back()),
      redo: () => {
        out = takeFromPage(from, ids);
        back = rehome(blocks, from, toPage);
      },
    },
  });
  settle(to, placed.map((b) => b.id));
  notify({ title: `Moved here from ${titleOf(from)}`, body: "⌘Z puts it back.", pageId: from }, { inAppOnly: true });
}

/** Editor.tsx: for a block dragged from another page over this one, where it would go (between which lines). */
export function editorDropSpot(editor: AnyEditor, d: BlockDrag, e: DragEvent): Hit | null {
  const root = editor.domElement;
  if (d.editor === editor || !editor.isEditable || !root) return null;
  // In its own page (opened again), the moved blocks themselves aren't places to drop.
  const moving = shown.get(editor) === d.pageId ? d.ids.map((id) => root.querySelector(`[data-node-type="blockContainer"][data-id="${CSS.escape(id)}"]`)) : [];
  let best: { id: string; r: DOMRect; dist: number } | null = null;
  for (const el of root.querySelectorAll<HTMLElement>('[data-node-type="blockContainer"][data-id]')) {
    if (moving.some((m) => m?.contains(el))) continue;
    const r = el.firstElementChild?.getBoundingClientRect();
    if (!r || !r.height) continue;
    const dist = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
    if (!best || dist < best.dist) best = { id: el.dataset.id!, r, dist };
  }
  if (!best) return null;
  let place: "before" | "after" = e.clientY < best.r.top + best.r.height / 2 ? "before" : "after";
  let refId = best.id;
  if (place === "after") {
    // Under a block with blocks inside it: it goes first inside (where the line shows).
    const kid = ((editor.getBlock(refId)?.children ?? []) as MovedBlock[]).find((k) => !d.ids.includes(k.id) || shown.get(editor) !== d.pageId);
    if (kid) [refId, place] = [kid.id, "before"];
  }
  return {
    target: { kind: "editor", editor, refId, place },
    el: root,
    line: { top: e.clientY < best.r.top + best.r.height / 2 ? best.r.top : best.r.bottom, left: best.r.left, width: best.r.width },
  };
}

// ---------- drop zones ----------
//
// A database (DatabaseView), the sidebar or a page (Editor) registers itself with useBlockDropZone
// and says what's under the pointer. One listener on the whole window, in front of everything else,
// handles a block dropped on a zone: the page editor (BlockNote) would otherwise act on it first,
// moving the block within the page, or treating a drop outside the page as moving it out.

export interface Hit {
  /** Nothing to drop on, but holding still does something (opens a page). */
  target?: DropTarget | EditorSpot;
  el: HTMLElement;
  label?: string;
  /** Show a line here (between blocks) instead of lighting up `el`. */
  line?: { top: number; left: number; width: number };
  /** Holding the block here a moment does this (opens the page). */
  onHold?: () => void;
}
export type Resolve = (under: Element, d: BlockDrag, e: DragEvent) => Hit | null;

const zones = new Map<HTMLElement, { current: Resolve }>();
let lit: HTMLElement | null = null;
let lineEl: HTMLDivElement | null = null;
function light(hit: Hit | null) {
  const el = hit && !hit.line ? hit.el : null;
  if (lit && lit !== el) {
    lit.classList.remove("block-drop");
    delete lit.dataset.dropLabel;
  }
  lit = el;
  if (el) {
    // (Every time: the page redrawing, when one opens, can take it off.)
    el.classList.add("block-drop");
    if (hit?.label) el.dataset.dropLabel = hit.label;
    else delete el.dataset.dropLabel;
  }
  const line = hit?.line;
  if (!line) {
    lineEl?.remove();
    lineEl = null;
    return;
  }
  if (!lineEl) {
    lineEl = document.createElement("div");
    lineEl.className = "block-drop-line";
    document.body.appendChild(lineEl);
  }
  Object.assign(lineEl.style, { top: `${line.top}px`, left: `${line.left}px`, width: `${line.width}px` });
}

// Holding still over a page in the sidebar opens it (like folders in Finder).
const HOLD_MS = 700;
let holdEl: HTMLElement | null = null;
let holdTimer: ReturnType<typeof setTimeout> | undefined;
function hold(el: HTMLElement | null, run?: () => void) {
  if (holdEl === el) return;
  clearTimeout(holdTimer);
  holdEl?.classList.remove("block-hold");
  holdEl = el;
  if (!el || !run) return;
  el.classList.add("block-hold");
  holdTimer = setTimeout(() => {
    el.classList.remove("block-hold");
    // Only if the drag is still going (it can end without telling us; see install).
    if (drag && Date.now() - lastDragEvent < 1500) run();
  }, HOLD_MS);
}

function hitAt(e: DragEvent): { d: BlockDrag; hit: Hit } | null {
  const d = drag;
  if (!d || !(e.target instanceof Element)) return null;
  // The innermost zone with something to say (a database inside a page, before the page).
  for (let n: Element | null = e.target; n; n = n.parentElement) {
    const hit = zones.get(n as HTMLElement)?.current(e.target, d, e);
    if (hit) return { d, hit };
  }
  return null;
}

/**
 * The page editor forgets its drag when the browser says the drag ended; since the drop was ours,
 * make sure of it now (a drag it still remembered would be dropped again by the next drag).
 */
function finishEditorDrag(editor: AnyEditor) {
  // (Through an open page's editor too: when the page the drag started in has closed, its own
  // editor can't take away the drag's picture any more.)
  for (const e of new Set([editor, ...shown.keys()]))
    try {
      e.getExtension(SideMenuExtension)?.blockDragEnd();
    } catch {
      /* already ended, or that editor is gone */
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
  const seen = () => (lastDragEvent = Date.now());
  window.addEventListener("dragenter", seen, true);
  // BlockNote (the page editor) sends drag events of its own into a page near the pointer; they're
  // not where the pointer really is.
  const synthetic = (e: Event) => (e as { synthetic?: boolean }).synthetic === true;
  // A block from a page that has closed: the page editors don't know about the drag (one would
  // paste a copy of the block, leaving it in the closed page too), so only this file handles it.
  const foreign = () => !!drag && !shown.has(drag.editor);
  window.addEventListener(
    "dragover",
    (e) => {
      if (synthetic(e)) return;
      seen();
      const f = hitAt(e);
      hold(f?.hit.el ?? null, f?.hit.onHold);
      if (foreign()) e.stopPropagation();
      if (!f?.hit.target) return light(null);
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      light(f.hit);
    },
    true,
  );
  window.addEventListener(
    "drop",
    (e) => {
      if (synthetic(e)) return;
      const f = hitAt(e);
      light(null);
      hold(null);
      // When the page the drag started in has closed, the browser doesn't say the drag ended.
      setTimeout(endBlockDrag, 0);
      if (foreign()) {
        e.preventDefault();
        e.stopPropagation();
      }
      const target = f?.hit.target;
      if (!f || !target) return;
      e.preventDefault();
      e.stopPropagation();
      if (target.kind === "editor") moveIntoEditor(f.d, target);
      else moveBlocksInto(f.d, target);
      finishEditorDrag(f.d.editor);
      endBlockDrag();
    },
    true,
  );
  window.addEventListener("dragleave", (e) => {
    if (e.relatedTarget) return;
    light(null); // left the window
    hold(null);
  });
  // The mouse moving with no button held means no drag is going on (the browser sends no mouse
  // moves during one); one that ended without telling us (cancelled after its page closed) is over.
  window.addEventListener(
    "mousemove",
    (e) => {
      if (drag && e.buttons === 0 && Date.now() - lastDragEvent > 300) endBlockDrag();
    },
    true,
  );
  listeners.add(() => {
    if (drag) return;
    light(null);
    hold(null);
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
