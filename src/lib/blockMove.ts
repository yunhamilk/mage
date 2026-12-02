// Blocks dragged from a page into a database (see components/blockDrag.ts): what a picture, video,
// audio or file block becomes in a Files & media column, and what a new row made from blocks is called.
import { fileEntry } from "./files.ts";

export interface MovedBlock {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: unknown[];
}

const MEDIA = new Set(["image", "video", "audio", "file"]);

/** A picture, video, audio or file block, as a Files & media value; null for anything else. */
export function asFileValue(b: MovedBlock): string | null {
  const url = typeof b.props?.url === "string" ? b.props.url : "";
  if (!MEDIA.has(b.type) || !url) return null;
  const name = String(b.props?.name || b.props?.caption || url.split(/[/?#]/).filter(Boolean).pop() || "file");
  return fileEntry(url, name);
}

/** A short name for a row made from blocks: the file's name, "Drawing", or the first words. */
export function titleFor(blocks: MovedBlock[]): string {
  const b = blocks[0];
  if (!b) return "";
  if (b.type === "drawing") return "Drawing";
  if (MEDIA.has(b.type)) {
    const name = String(b.props?.caption || b.props?.name || "");
    return name.replace(/\.[a-z0-9]{1,8}$/i, "") || { image: "Picture", video: "Video", audio: "Recording", file: "File" }[b.type] || "";
  }
  const words: string[] = [];
  const walk = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (n && typeof n === "object") {
      const o = n as { type?: string; text?: string; content?: unknown };
      if (o.type === "text" && typeof o.text === "string") words.push(o.text);
      if (o.content) walk(o.content);
    }
  };
  walk(b.content);
  return words.join("").trim().slice(0, 80);
}


// ----- taking blocks out of a saved page, and putting them back -----
// Used when a block is dragged out of a page that has since closed (another page was opened while
// dragging), so its saved copy is changed instead of the editor.

/** Where a block was in a page, to put it back there. */
export interface Spot {
  parentId: string | null;
  prevId: string | null;
  nextId: string | null;
  index: number;
}

interface Found {
  block: MovedBlock;
  list: MovedBlock[];
  index: number;
  parentId: string | null;
}

/** Finds a block in page content, at any depth. */
function locate(list: MovedBlock[], id: string, parentId: string | null = null): Found | null {
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.id === id) return { block: b, list, index: i, parentId };
    const inner = Array.isArray(b.children) ? locate(b.children as MovedBlock[], id, b.id) : null;
    if (inner) return inner;
  }
  return null;
}

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The blocks with these ids (at any depth), in the order given. */
export function findBlocks(content: MovedBlock[], ids: string[]): MovedBlock[] {
  return ids.map((id) => locate(content, id)?.block).filter((b): b is MovedBlock => !!b);
}

/** Takes blocks out of page content. Returns the content without them, the blocks, and where each was. */
export function takeBlocks(content: MovedBlock[], ids: string[]): { content: MovedBlock[]; blocks: MovedBlock[]; spots: Spot[] } {
  const next = copy(content);
  // Where each one is, before any is taken out (so blocks next to each other go back in order).
  const found = ids.map((id) => locate(next, id)).filter((f): f is Found => !!f);
  const spots = found.map((f) => ({
    parentId: f.parentId,
    prevId: f.list[f.index - 1]?.id ?? null,
    nextId: f.list[f.index + 1]?.id ?? null,
    index: f.index,
  }));
  for (const f of found) f.list.splice(f.list.indexOf(f.block), 1);
  return { content: next, blocks: found.map((f) => f.block), spots };
}

/** Puts blocks back where `takeBlocks` found them, as near as the page allows now. Blocks already in the page are left alone. */
export function putBlocks(content: MovedBlock[], blocks: MovedBlock[], spots: Spot[]): MovedBlock[] {
  const next = copy(content);
  blocks.forEach((b, i) => {
    const s = spots[i];
    if (!s || locate(next, b.id)) return;
    const parent = s.parentId ? locate(next, s.parentId)?.block : undefined;
    const list = parent ? ((parent.children ??= []) as MovedBlock[]) : next;
    const prev = s.prevId ? list.findIndex((x) => x.id === s.prevId) : -1;
    const after = s.nextId ? list.findIndex((x) => x.id === s.nextId) : -1;
    const at = prev >= 0 ? prev + 1 : after >= 0 ? after : Math.min(s.index, list.length);
    list.splice(at, 0, copy(b));
  });
  return next;
}
