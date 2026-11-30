// "Files & media" columns: each value is a list of "address|file name" (the address is where the
// file is kept next to the notebook, e.g. notebook://uploads/ab12.pdf).
import type { PropertyValue } from "./types.ts";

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
