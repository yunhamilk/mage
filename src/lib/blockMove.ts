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

