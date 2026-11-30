// Getting things out: a database view as a spreadsheet (.csv) or a web page (.html), and the
// whole notebook as plain files (Markdown pages + CSV databases) that any app can open.
import type { DatabaseSchema, PageMeta, Property, PropertyValue, View } from "./types.ts";
import { displayText } from "./query.ts";
import { effectiveType } from "./formula.ts";
import { formatDate } from "./dates.ts";

function cell(p: Property, v: PropertyValue, titleOf?: (id: string) => string): string {
  if (v === null || v === undefined) return "";
  if (p.type === "relation" && Array.isArray(v)) return v.map((id) => titleOf?.(id) ?? id).join(", ");
  if (p.type === "timer" && typeof v === "number") return `${Math.round(v / 60)} min`;
  if (effectiveType(p) === "date" && typeof v === "string") return v.replace("T", " ");
  if (p.type === "checkbox" || typeof v === "boolean") return v ? "Yes" : "No";
  return displayText(p, v);
}

const csvField = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** A view's rows as CSV: Name first, then the columns shown in the view. */
export function toCsv(rows: PageMeta[], schema: DatabaseSchema, view?: View, titleOf?: (id: string) => string): string {
  const props = schema.properties.filter((p) => !view?.hiddenProperties.includes(p.id));
  const lines = [["Name", ...props.map((p) => p.name)]];
  for (const r of rows) lines.push([r.title, ...props.map((p) => cell(p, r.props[p.id] ?? null, titleOf))]);
  return "﻿" + lines.map((l) => l.map(csvField).join(",")).join("\r\n") + "\r\n";
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const CHIP: Record<string, [string, string]> = {
  gray: ["#e3e2e0", "#32302c"], brown: ["#eee0da", "#442a1e"], orange: ["#fadec9", "#49290e"],
  yellow: ["#fdecc8", "#402c1b"], green: ["#dbeddb", "#1c3829"], blue: ["#d3e5ef", "#183347"],
  purple: ["#e8deee", "#412454"], pink: ["#f5e0e9", "#4c2337"], red: ["#ffe2dd", "#5d1715"],
};

function htmlCell(p: Property, v: PropertyValue, titleOf?: (id: string) => string): string {
  if (v === null || v === undefined || v === "") return "";
  if (p.type === "relation" && Array.isArray(v)) return esc(v.map((id) => titleOf?.(id) ?? "").filter(Boolean).join(", "));
  if (p.options) {
    const ids = Array.isArray(v) ? v : [v];
    return ids
      .map((id) => p.options!.find((o) => o.id === id))
      .filter(Boolean)
      .map((o) => {
        const [bg, fg] = CHIP[o!.color] ?? [`${o!.color}33`, "inherit"];
        return `<span class="chip" style="background:${bg};color:${fg}">${esc(o!.name)}</span>`;
      })
      .join(" ");
  }
  if (effectiveType(p) === "date" && typeof v === "string") return esc(formatDate(v));
  if (typeof v === "boolean") return v ? "✓" : "";
  if (p.type === "url") return `<a href="${esc(String(v))}">${esc(String(v))}</a>`;
  return esc(String(v)).replace(/\n/g, "<br>");
}

/**
 * A view as a standalone web page: one file you can open, email, put on any website or embed
 * (e.g. GitHub Pages, then <iframe>). It's a snapshot of today's data, not a live copy.
 */
export function toHtml(title: string, rows: PageMeta[], schema: DatabaseSchema, view?: View, titleOf?: (id: string) => string): string {
  const props = schema.properties.filter((p) => !view?.hiddenProperties.includes(p.id));
  const head = ["Name", ...props.map((p) => p.name)].map((h) => `<th>${esc(h)}</th>`).join("");
  const body = rows
    .map((r) => `<tr><td class="name">${esc(r.title || "Untitled")}</td>${props.map((p) => `<td>${htmlCell(p, r.props[p.id] ?? null, titleOf)}</td>`).join("")}</tr>`)
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light dark; --b: rgba(55,53,47,.12); --t: #37352f; --m: rgba(55,53,47,.55); --bg: #fff; }
  @media (prefers-color-scheme: dark) { :root { --b: rgba(255,255,255,.1); --t: rgba(255,255,255,.86); --m: rgba(255,255,255,.5); --bg: #191919; } }
  body { margin: 0; padding: 32px 16px; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, sans-serif; color: var(--t); background: var(--bg); }
  main { max-width: 1100px; margin: 0 auto; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  .meta { color: var(--m); font-size: 12px; margin-bottom: 20px; }
  .wrap { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid var(--b); padding: 6px 10px; text-align: left; vertical-align: top; }
  th { color: var(--m); font-weight: 500; white-space: nowrap; }
  tr > :first-child { border-left: 0; } tr > :last-child { border-right: 0; }
  td.name { font-weight: 600; }
  .chip { display: inline-block; padding: 0 7px; border-radius: 4px; font-size: 13px; margin: 1px 2px 1px 0; }
  a { color: inherit; }
</style></head>
<body><main>
<h1>${esc(title)}</h1>
<div class="meta">${rows.length} rows · exported ${esc(new Date().toLocaleDateString(undefined, { dateStyle: "long" }))}</div>
<div class="wrap"><table><thead><tr>${head}</tr></thead><tbody>
${body}
</tbody></table></div>
</main></body></html>
`;
}

/** Turns a title into a safe file name. */
export function fileName(title: string, fallback = "Untitled"): string {
  return (title.trim() || fallback).replace(/[\\/:*?"<>|\n\r]+/g, " ").slice(0, 80).trim() || fallback;
}

export function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
