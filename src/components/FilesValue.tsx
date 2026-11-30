// "Files & media" values: photos, scans, PDFs or any file, kept next to the notebook (in its
// uploads folder), so they're included in backups and sync. Click one to look at it.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileText, Plus, X } from "lucide-react";
import { notebook } from "../engine/workspace.ts";
import { fileEntry, fileExt, fileKind, filesOf, isImage, isPdf, isVideo, type FileKind, type FileRef } from "../lib/files.ts";
import type { PropertyValue } from "../lib/types.ts";

type Variant = "cell" | "panel" | "card";

/** A stored file's address as one the browser can show (blank while loading). */
export function useFileUrl(url: string, type?: string) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!url) return;
    let on = true;
    let made = "";
    notebook()
      .resolveFileUrl(url)
      .then(async (u) => {
        // PDFs only show in the viewer when the browser knows they're PDFs.
        if (type && u.startsWith("blob:")) {
          const b = await (await fetch(u)).blob();
          made = URL.createObjectURL(new Blob([b], { type }));
          u = made;
        }
        if (on) setSrc(u);
      })
      .catch(() => {});
    return () => {
      on = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, type]);
  return src;
}

/** Saves files next to the notebook; returns the values to add to a Files & media column. */
export async function saveFiles(list: FileList | File[]): Promise<string[]> {
  const out: string[] = [];
  for (const f of Array.from(list)) {
    const ext = f.name.includes(".") ? f.name.split(".").pop()! : (f.type.split("/")[1] ?? "bin");
    const url = await notebook().putFile(f, ext);
    out.push(fileEntry(url, f.name || `file.${ext}`));
  }
  return out;
}

export function FilesValue({
  value,
  onChange,
  variant,
}: {
  value: PropertyValue;
  onChange: (v: PropertyValue) => void;
  variant: Variant;
}) {
  const raw = Array.isArray(value) ? value : [];
  const files = filesOf(value);
  const input = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState<FileRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const editable = variant !== "card";
  if (!editable && !files.length) return null;

  const add = async (list: FileList | File[]) => {
    setBusy(true);
    try {
      const added = await saveFiles(list);
      if (added.length) onChange([...raw, ...added]);
    } catch {
      alert("Couldn't save that file. Check there's space on your computer and try again.");
    } finally {
      setBusy(false);
    }
  };
  const remove = (i: number) => {
    const next = raw.filter((_, j) => j !== i);
    onChange(next.length ? next : null);
  };

  return (
    <div
      className={`files-value ${variant} ${over ? "drop" : ""} ${files.length ? "" : "empty"}`}
      onClick={(e) => editable && e.stopPropagation()}
      onDragOver={(e) => {
        if (editable && e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!editable || !e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        add(e.dataTransfer.files);
      }}
    >
      {files.map((f, i) => (
        <FileThumb
          key={`${f.url}${i}`}
          file={f}
          big={variant === "panel"}
          onOpen={() => setViewing(f)}
          onRemove={editable ? () => remove(i) : undefined}
        />
      ))}
      {editable && (
        <button className="files-add" title="Add files, or drop them here" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? (
            "Adding…"
          ) : (
            <>
              <Plus size={13} />
              {variant === "panel" || !files.length ? " Add files" : ""}
            </>
          )}
        </button>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) add(e.target.files);
          e.target.value = "";
        }}
      />
      {viewing && <FileViewer file={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function FileThumb({ file, big, onOpen, onRemove }: { file: FileRef; big: boolean; onOpen: () => void; onRemove?: () => void }) {
  const img = isImage(file.name);
  const src = useFileUrl(img ? file.url : "");
  return (
    <span className={`file-thumb ${img ? "img" : ""} ${big ? "big" : ""}`} title={file.name}>
      <button
        className="file-open"
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
      >
        {img && src ? (
          <img src={src} alt={file.name} />
        ) : (
          <>
            <FileText size={13} /> <span className="file-name">{file.name}</span>
          </>
        )}
      </button>
      {onRemove && (
        <button
          className="file-x"
          aria-label={`Remove ${file.name}`}
          onClick={(e) => {
            e.stopPropagation();
            if (confirm(`Remove "${file.name}" from this row?`)) onRemove();
          }}
        >
          <X size={11} />
        </button>
      )}
    </span>
  );
}

/** A big look at one file: photos, PDFs and recordings show here; anything else can be downloaded. */
export function FileViewer({ file, kind, onClose }: { file: FileRef; kind?: FileKind; onClose: () => void }) {
  const what = kind ?? fileKind(file);
  const names = [file.name, file.url.split(/[?#]/)[0]];
  const pdf = what === "document" && names.some(isPdf);
  const video = what === "recording" && names.some(isVideo);
  const src = useFileUrl(file.url, pdf ? "application/pdf" : undefined);
  // A name without an ending (a caption, say) still downloads as the right kind of file.
  const ext = fileExt(file).toLowerCase();
  const download = /\.[a-z0-9]{1,8}$/i.test(file.name) || !ext ? file.name : `${file.name}.${ext}`;
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="file-viewer" onMouseDown={(e) => e.stopPropagation()}>
        <div className="file-viewer-head">
          <span className="file-viewer-name">{file.name}</span>
          <span className="spacer" />
          {src && (
            <a className="btn sm" href={src} download={download}>
              <Download size={14} /> Download
            </a>
          )}
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="file-viewer-body">
          {!src ? (
            <p className="muted">Loading…</p>
          ) : what === "image" ? (
            <img src={src} alt={file.name} />
          ) : pdf ? (
            <iframe src={src} title={file.name} />
          ) : video ? (
            <video src={src} controls autoPlay />
          ) : what === "recording" ? (
            <audio src={src} controls autoPlay />
          ) : (
            <p className="muted">There's no preview for this kind of file. Use Download to open it.</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
