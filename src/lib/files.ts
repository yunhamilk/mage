// "Files & media" columns: each value is a list of "address|file name" (the address is where the
// file is kept next to the notebook, e.g. notebook://uploads/ab12.pdf).
import type { DatabaseSchema, PageMeta, PropertyValue } from "./types.ts";

export interface FileRef {
  url: string;
  name: string;
}

export const fileEntry = (url: string, name: string) => `${url}|${name.replace(/\|/g, " ")}`;

export function parseFile(entry: string): FileRef {
  const i = entry.indexOf("|");
  if (i < 0) return { url: entry, name: decodeURIComponent(entry.split(/[/?#]/).filter(Boolean).pop() ?? entry) };
  return { url: entry.slice(0, i), name: entry.slice(i + 1) };
}

export const filesOf = (v: PropertyValue): FileRef[] => (Array.isArray(v) ? v.map(parseFile) : []);

export const isImage = (name: string) => /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(name);
export const isPdf = (name: string) => /\.pdf$/i.test(name);

// ---------- every file in the notebook (for All pages → Files) ----------

export type FileKind = "image" | "document" | "recording";

const AUDIO = /\.(mp3|m4a|wav|aac|ogg|oga|opus|flac|weba|aiff?|caf|amr)$/i;
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|3gp|ogv)$/i;
export const isAudio = (name: string) => AUDIO.test(name);
export const isVideo = (name: string) => VIDEO.test(name);

/** Pictures, recordings (audio and video), or documents (everything else: PDFs, Word files…). */
export function fileKind(f: FileRef, blockType?: string): FileKind {
  if (blockType === "image") return "image";
  if (blockType === "audio" || blockType === "video") return "recording";
  const names = [f.name, f.url.split(/[?#]/)[0]];
  if (names.some(isImage)) return "image";
  if (names.some((n) => isAudio(n) || isVideo(n))) return "recording";
  return "document";
}

/** "PDF", "PNG"… from the file's name or address ("" when there's none). */
export function fileExt(f: FileRef): string {
  for (const s of [f.name, f.url.split(/[?#]/)[0]]) {
    const m = /\.([a-z0-9]{1,8})$/i.exec(s);
    if (m) return m[1].toUpperCase();
  }
  return "";
}

export interface FoundFile extends FileRef {
  kind: FileKind;
  /** The page (or database row) the file is in. */
  pageId: string;
  /** For a Files & media column: the column's name. */
  column?: string;
}

const KIND_WORD: Record<FileKind, string> = { image: "Picture", document: "File", recording: "Recording" };
const UPLOAD = /^notebook:\/\/uploads\/[0-9a-f-]{36}\./i;

/**
 * The files in a page body: pictures, videos, audio and file blocks (the editor stores each as
 * { type, props: { url, name, caption } }), at any depth (inside toggles, lists…).
 */
export function filesInContent(blocks: unknown): Omit<FoundFile, "pageId">[] {
  const out: Omit<FoundFile, "pageId">[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const o = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown };
    const url = o.props?.url;
    if ((o.type === "image" || o.type === "video" || o.type === "audio" || o.type === "file") && typeof url === "string" && url) {
      const named = typeof o.props?.name === "string" ? o.props.name.trim() : "";
      const caption = typeof o.props?.caption === "string" ? o.props.caption.trim() : "";
      const ref: FileRef = { url, name: named };
      const kind = fileKind(ref, o.type);
      // Uploads are stored under a random name, so that's no help: say what it is instead.
      let name = named || caption;
      if (!name) {
        const ext = fileExt(ref).toLowerCase();
        name = UPLOAD.test(url) ? `${KIND_WORD[kind]}${ext ? `.${ext}` : ""}` : parseFile(url).name;
      }
      out.push({ url, name, kind });
    }
    // Pictures placed in a drawing.
    if (o.type === "drawing" && typeof o.props?.images === "string") {
      try {
        const imgs = JSON.parse(o.props.images) as { url?: unknown }[];
        for (const m of Array.isArray(imgs) ? imgs : []) {
          if (typeof m?.url !== "string" || !m.url) continue;
          const ext = fileExt({ url: m.url, name: "" }).toLowerCase();
          out.push({ url: m.url, name: `Picture in a drawing${ext ? `.${ext}` : ""}`, kind: "image" });
        }
      } catch {
        /* not a list */
      }
    }
    if (o.children) walk(o.children);
  };
  walk(blocks);
  return out;
}

/** A database row's Files & media values. */
export function filesInRow(page: PageMeta, schema: DatabaseSchema | null | undefined): Omit<FoundFile, "pageId">[] {
  const out: Omit<FoundFile, "pageId">[] = [];
  for (const prop of schema?.properties ?? []) {
    if (prop.type !== "files") continue;
    for (const f of filesOf(page.props?.[prop.id] ?? null)) out.push({ ...f, kind: fileKind(f), column: prop.name });
  }
  return out;
}

export const FILE_KINDS: { kind: FileKind; label: string; desc?: string }[] = [
  { kind: "image", label: "Images" },
  { kind: "document", label: "Documents", desc: "PDFs and any other file" },
  { kind: "recording", label: "Recordings", desc: "Audio and video" },
];
