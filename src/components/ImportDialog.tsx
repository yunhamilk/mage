// "Import from Notion": pick an export, check what was found, then bring it in.
import { useState } from "react";
import { createPortal } from "react-dom";
import { unzipSync } from "fflate";
import { BlockNoteEditor } from "@blocknote/core";
import { ChevronRight, Upload, X } from "lucide-react";
import { api } from "../lib/api.ts";
import { buildImport, readExport, type ColumnPlan, type ExportSummary } from "../lib/notionImport.ts";
import { TYPE_LABELS } from "../lib/schemaOps.ts";
import type { PropertyType } from "../lib/types.ts";
import { navigate, pageHref } from "../lib/router.ts";
import { useStore } from "../store.ts";
import { PropIcon } from "./PropIcon.tsx";

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
};

/** Unzips Notion's export. Big workspaces come as a zip of zips, so open those too. */
function unzipAll(bytes: Uint8Array, into = new Map<string, Uint8Array>()) {
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (path.endsWith("/")) continue;
    if (path.toLowerCase().endsWith(".zip")) unzipAll(data, into);
    else into.set(path, data);
  }
  return into;
}

type Step =
  | { name: "pick"; error?: string }
  | { name: "preview"; files: Map<string, Uint8Array>; summary: ExportSummary }
  | { name: "working"; message: string };

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>({ name: "pick" });
  const [columns, setColumns] = useState(new Map<string, ColumnPlan[]>());
  const [openDb, setOpenDb] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const readFile = async (file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const files = file.name.toLowerCase().endsWith(".zip")
        ? unzipAll(bytes)
        : new Map([[file.name, bytes]]);
      const summary = readExport(files);
      if (!summary.databases.length && !summary.pages.length) {
        setStep({ name: "pick", error: "That file doesn't look like a Notion export (no pages or databases found)." });
        return;
      }
      setColumns(new Map(summary.databases.map((d) => [d.path, d.columns])));
      setOpenDb(summary.databases.length === 1 ? summary.databases[0].path : null);
      setStep({ name: "preview", files, summary });
    } catch {
      setStep({ name: "pick", error: "Couldn't read that file. Choose the .zip Notion gave you, or a .csv." });
    }
  };

  const run = async (files: Map<string, Uint8Array>, summary: ExportSummary) => {
    try {
      // 1. Copy images into this notebook's own uploads folder.
      const uploads = new Map<string, string>();
      for (const [i, path] of summary.images.entries()) {
        setStep({ name: "working", message: `Copying images… ${i + 1} of ${summary.images.length}` });
        const type = MIME[path.split(".").pop()!.toLowerCase()];
        if (!type) continue;
        const file = new File([files.get(path)! as BlobPart], path.split("/").pop()!, { type });
        uploads.set(path, await api.upload(file));
      }
      // 2. Convert pages to editor blocks and work out where everything goes.
      setStep({ name: "working", message: "Converting pages…" });
      await new Promise((r) => setTimeout(r, 30)); // let the message paint
      const editor = BlockNoteEditor.create();
      const pages = buildImport(files, summary, {
        toBlocks: (md) => editor.tryParseMarkdownToBlocks(md),
        uploads,
        columns,
        wrapperTitle: "Imported from Notion",
      });
      // 3. Save it all in one go.
      setStep({ name: "working", message: `Saving ${pages.length} pages…` });
      await api.importPages(pages);
      await useStore.getState().load();
      const first = pages.find((p) => !p.parentId);
      if (first?.id) navigate(pageHref(first.id));
      onClose();
    } catch (e) {
      setStep({ name: "pick", error: `Import failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  const setColumn = (dbPath: string, index: number, patch: Partial<ColumnPlan>) =>
    setColumns((m) => {
      const next = new Map(m);
      next.set(dbPath, next.get(dbPath)!.map((c) => (c.index === index ? { ...c, ...patch } : c)));
      return next;
    });

  return createPortal(
    <div className="modal-backdrop" onMouseDown={step.name === "working" ? undefined : onClose}>
      <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>Import from Notion</h2>
          {step.name !== "working" && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          )}
        </div>

        {step.name === "pick" && (
          <>
            <ol className="steps">
              <li>
                In Notion, open the page you want (your calendar, or a page that contains everything) and click{" "}
                <em>•••</em> in the top-right corner, then <em>Export</em>.
              </li>
              <li>
                Choose <em>Markdown &amp; CSV</em>, turn on <em>Include subpages</em>, and click <em>Export</em>. (To
                export everything, use <em>Settings → General → Export all workspace content</em> instead.)
              </li>
              <li>Pick the .zip file Notion downloads (no need to unzip it).</li>
            </ol>
            <label
              className={`dropzone ${dragging ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) readFile(f);
              }}
            >
              <Upload size={20} />
              <span>Drop the export here, or click to choose</span>
              <span className="muted small">.zip or .csv</span>
              <input
                type="file"
                accept=".zip,.csv"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) readFile(f);
                }}
              />
            </label>
            {step.error && <p className="notice error">{step.error}</p>}
            <p className="muted small">
              Everything is copied into this notebook on your computer. Nothing is uploaded anywhere.
            </p>
          </>
        )}

        {step.name === "preview" && (
          <>
            <p>
              Found <strong>{step.summary.databases.length}</strong>{" "}
              {step.summary.databases.length === 1 ? "database" : "databases"} and{" "}
              <strong>{step.summary.pages.length}</strong> {step.summary.pages.length === 1 ? "page" : "pages"}
              {step.summary.images.length ? (
                <>
                  , with <strong>{step.summary.images.length}</strong>{" "}
                  {step.summary.images.length === 1 ? "image" : "images"}
                </>
              ) : null}
              . Check the column types below. They were guessed from your data.
            </p>
            <div className="import-dbs">
              {step.summary.databases.map((db) => {
                const cols = columns.get(db.path) ?? [];
                const open = openDb === db.path;
                return (
                  <div key={db.path} className="import-db">
                    <button className="import-db-head" onClick={() => setOpenDb(open ? null : db.path)}>
                      <ChevronRight size={14} className={`chev ${open ? "open" : ""}`} />
                      <span className="import-db-title">{db.title || "Untitled"}</span>
                      <span className="muted small">
                        {db.rows.length} rows · {cols.filter((c) => c.include).length + 1} columns
                      </span>
                    </button>
                    {open && (
                      <table className="import-cols">
                        <tbody>
                          <tr>
                            <td />
                            <td>
                              <PropIcon type="title" /> {db.header[0] || "Name"}
                            </td>
                            <td className="muted small">Page title</td>
                            <td className="muted small sample">{db.rows[0]?.[0]}</td>
                          </tr>
                          {cols.map((c) => (
                            <tr key={c.index} className={c.include ? "" : "excluded"}>
                              <td>
                                <input
                                  type="checkbox"
                                  className="checkbox"
                                  checked={c.include}
                                  title="Include this column"
                                  onChange={(e) => setColumn(db.path, c.index, { include: e.target.checked })}
                                />
                              </td>
                              <td>
                                <PropIcon type={c.type} /> {c.name}
                              </td>
                              <td>
                                <select
                                  className="select sm"
                                  value={c.type}
                                  onChange={(e) =>
                                    setColumn(db.path, c.index, { type: e.target.value as PropertyType })
                                  }
                                >
                                  {(Object.keys(TYPE_LABELS) as PropertyType[]).map((t) => (
                                    <option key={t} value={t}>
                                      {TYPE_LABELS[t]}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="muted small sample">
                                {db.rows.find((r) => r[c.index]?.trim())?.[c.index] ?? ""}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="dialog-actions">
              <button className="btn ghost" onClick={() => setStep({ name: "pick" })}>
                Back
              </button>
              <button className="btn primary" onClick={() => run(step.files, step.summary)}>
                Import
              </button>
            </div>
          </>
        )}

        {step.name === "working" && <p className="working">{step.message}</p>}
      </div>
    </div>,
    document.body,
  );
}
