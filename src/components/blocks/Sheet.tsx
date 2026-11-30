// Google Sheets in a page:
//   - /sheet: the spreadsheet itself, in Google's editor, so you can edit it right here (it uses
//     your Google sign-in in this browser; nothing goes through Mage).
//   - /cell: one cell's value inside your text, kept up to date (see components/sheetCells.ts):
//     from sheets shared as "Anyone with the link", or any sheet once Google Sheets is connected.
import { useEffect, useRef, useState } from "react";
import { createReactBlockSpec, createReactInlineContentSpec } from "@blocknote/react";
import { ExternalLink, FileSpreadsheet, RefreshCw } from "lucide-react";
import { notebook } from "../../engine/workspace.ts";
import { desktopBridge } from "../../engine/desktopStorage.ts";
import { Popover, usePopover } from "../Popover.tsx";
import {
  ago,
  canConnectSheets,
  connectSheets,
  lastSheetLink,
  refreshCell,
  rememberSheetLink,
  useSheetCell,
} from "../sheetCells.ts";
import { googleState } from "../../lib/calendar/google.ts";
import {
  cellLabel,
  parseCellRef,
  parseSheetLink,
  sheetEditUrl,
  sheetOpenUrl,
  type CellRef,
  type SheetRef,
} from "../../lib/sheets.ts";

const offline = () => notebook().getSetting<boolean>("privacy.offline") === true;
const inDesktopApp = () => !!desktopBridge();

// ---------- the spreadsheet block ----------

function SheetView({
  url,
  height,
  menus,
  editable,
  update,
}: {
  url: string;
  height: number;
  menus: boolean;
  editable: boolean;
  update: (p: { url?: string; height?: number; menus?: boolean }) => void;
}) {
  const ref = parseSheetLink(url);
  const [h, setH] = useState(height);
  useEffect(() => setH(height), [height]);

  if (!ref) return <SheetSetup editable={editable} onDone={(link) => update({ url: link })} />;

  return (
    <div className="sheet-embed" contentEditable={false}>
      <div className="sheet-embed-head">
        <FileSpreadsheet size={15} className="sheet-icon" />
        <span className="sheet-embed-name">Google Sheet</span>
        <span className="spacer" />
        {editable && (
          <button className="tool-btn" onClick={() => update({ menus: !menus })} title="Google's menus and toolbar">
            {menus ? "Hide menus" : "Show menus"}
          </button>
        )}
        <a className="tool-btn" href={sheetOpenUrl(ref)} target="_blank" rel="noreferrer">
          Open <ExternalLink size={12} />
        </a>
        {editable && (
          <button className="tool-btn" onClick={() => update({ url: "" })}>
            Change
          </button>
        )}
      </div>
      {offline() ? (
        <div className="sheet-embed-note" style={{ height: h }}>
          Offline mode is on (Settings), so the sheet isn't loaded. Use Open to see it in Google Sheets.
        </div>
      ) : (
        <iframe
          className="sheet-frame"
          src={sheetEditUrl(ref, menus)}
          style={{ height: h }}
          title="Google Sheet"
          allow="clipboard-read; clipboard-write"
          loading="lazy"
        />
      )}
      {editable && (
        <div
          className="sheet-resize"
          title="Drag to change the height"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            // Keep the pointer even when it moves over the sheet itself.
            const el = e.currentTarget;
            el.setPointerCapture(e.pointerId);
            const startY = e.clientY;
            const startH = h;
            let latest = startH;
            const move = (ev: PointerEvent) => {
              latest = Math.max(200, Math.min(1600, Math.round(startH + ev.clientY - startY)));
              setH(latest);
            };
            const up = () => {
              el.removeEventListener("pointermove", move);
              el.removeEventListener("pointerup", up);
              update({ height: latest });
            };
            el.addEventListener("pointermove", move);
            el.addEventListener("pointerup", up);
          }}
        />
      )}
    </div>
  );
}

function SheetSetup({ editable, onDone }: { editable: boolean; onDone: (link: string) => void }) {
  const [link, setLink] = useState("");
  const ok = parseSheetLink(link) !== null;
  return (
    <div className="sheet-embed choosing" contentEditable={false}>
      <div className="task-choose-title">
        <FileSpreadsheet size={15} className="sheet-icon" /> Show a Google Sheet here
      </div>
      <form
        className="sheet-setup"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) {
            rememberSheetLink(link.trim());
            onDone(link.trim());
          }
        }}
      >
        <input
          className="input"
          placeholder="Paste the sheet's link (from the address bar or Share → Copy link)"
          value={link}
          disabled={!editable}
          onChange={(e) => setLink(e.target.value)}
        />
        <button className="btn primary sm" disabled={!ok || !editable}>
          Show sheet
        </button>
      </form>
      {link.trim() && !ok && <p className="sheet-hint warn">That doesn't look like a Google Sheets link.</p>}
      <p className="sheet-hint">
        {inDesktopApp()
          ? 'In the desktop app you can edit sheets shared as "Anyone with the link can edit". For others, use Open to edit them in your browser.'
          : "You can edit it right here while you're signed in to Google in this browser. Anyone else viewing this page needs access to the sheet too."}
      </p>
    </div>
  );
}

export const SheetBlock = createReactBlockSpec(
  {
    type: "sheet",
    propSchema: {
      url: { default: "" },
      height: { default: 460 },
      menus: { default: false },
    },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <SheetView
        url={block.props.url}
        height={block.props.height}
        menus={block.props.menus}
        editable={editor.isEditable}
        update={(p) => editor.updateBlock(block, { props: p })}
      />
    ),
  },
);

// ---------- one cell's value, inside text ----------

function SheetCellView({
  sheet,
  gid,
  cell,
  editable,
  onChange,
}: {
  sheet: string;
  gid: string;
  cell: string;
  editable: boolean;
  onChange: (p: { sheet: string; gid: string; cell: string }) => void;
}) {
  const ref: SheetRef | null = sheet ? (gid ? { id: sheet, gid } : { id: sheet }) : null;
  const c = cell ? parseCellRef(cell) : null;
  const state = useSheetCell(ref && c ? ref : null, ref ? c : null);
  const chip = useRef<HTMLSpanElement>(null);
  const pop = usePopover();
  const unset = !ref || !c;
  // A new cell asks which one straight away.
  useEffect(() => {
    if (unset && editable && chip.current) pop.open(chip.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const text = unset ? "Choose a sheet cell" : state.value === null ? (state.error ? `${c!.cell}?` : "…") : state.value || "(empty)";
  const tip = unset
    ? "A value from Google Sheets"
    : `${cellLabel(c!)} in Google Sheets · ${state.error ?? `updated ${ago(state.at)}`}`;
  return (
    <>
      <span
        ref={chip}
        className={`sheet-cell ${unset ? "unset" : ""} ${state.error ? "warn" : ""}`}
        title={tip}
        onClick={(e) => pop.toggle(e.currentTarget)}
      >
        <FileSpreadsheet size={12} className="sheet-icon" />
        {text}
      </span>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={330}>
          {unset ? (
            <CellSetup
              editable={editable}
              initial={{ link: lastSheetLink(), cell: "" }}
              onDone={(p) => {
                onChange(p);
                pop.close();
              }}
            />
          ) : (
            <CellDetails
              sheet={ref!}
              cell={c!}
              editable={editable}
              onChange={(p) => {
                onChange(p);
                pop.close();
              }}
            />
          )}
        </Popover>
      )}
    </>
  );
}

function CellDetails({
  sheet,
  cell,
  editable,
  onChange,
}: {
  sheet: SheetRef;
  cell: CellRef;
  editable: boolean;
  onChange: (p: { sheet: string; gid: string; cell: string }) => void;
}) {
  const state = useSheetCell(sheet, cell);
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <CellSetup
        editable={editable}
        initial={{ link: sheetOpenUrl(sheet), cell: cellLabel(cell) }}
        onDone={onChange}
      />
    );
  return (
    <div className="cell-details">
      <div className="cell-value">{state.value === null ? (state.error ? "—" : "…") : state.value || "(empty)"}</div>
      <div className="muted small">
        {cellLabel(cell)} in Google Sheets · {state.loading ? "reading…" : `updated ${ago(state.at)}`}
      </div>
      {state.error && <p className="sheet-hint warn">{state.error}</p>}
      {state.signIn && <SheetsSignIn kind={state.signIn} />}
      <p className="muted small">Kept up to date while this page is open (every minute, and when you come back).</p>
      <div className="button-row">
        <button className="btn sm" onClick={() => void refreshCell(sheet, cell)} disabled={state.loading}>
          <RefreshCw size={13} /> Refresh
        </button>
        <a className="btn sm" href={sheetOpenUrl(sheet)} target="_blank" rel="noreferrer">
          <ExternalLink size={13} /> Open sheet
        </a>
        {editable && (
          <button className="btn sm ghost" onClick={() => setEditing(true)}>
            Change
          </button>
        )}
      </div>
    </div>
  );
}

function CellSetup({
  initial,
  editable,
  onDone,
}: {
  initial: { link: string; cell: string };
  editable: boolean;
  onDone: (p: { sheet: string; gid: string; cell: string }) => void;
}) {
  const [link, setLink] = useState(initial.link);
  const [cellText, setCellText] = useState(initial.cell);
  const ref = parseSheetLink(link);
  const c = parseCellRef(cellText);
  const preview = useSheetCell(ref && c ? ref : null, ref ? c : null);
  return (
    <form
      className="cell-setup"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ref || !c) return;
        rememberSheetLink(link.trim());
        onDone({ sheet: ref.id, gid: ref.gid ?? "", cell: cellLabel(c) });
      }}
    >
      <div className="menu-hint">Show a value from Google Sheets</div>
      <label className="field">
        <span>Sheet link</span>
        <input
          className="input"
          autoFocus={!link}
          value={link}
          placeholder="https://docs.google.com/spreadsheets/d/…"
          onChange={(e) => setLink(e.target.value)}
        />
      </label>
      {link.trim() && !ref && <p className="sheet-hint warn">That doesn't look like a Google Sheets link.</p>}
      <label className="field">
        <span>Cell</span>
        <input
          className="input"
          autoFocus={!!link}
          value={cellText}
          placeholder="B2, or Budget!B2 for another tab"
          onChange={(e) => setCellText(e.target.value)}
        />
      </label>
      {cellText.trim() && !c && <p className="sheet-hint warn">Write one cell, like B2 or Budget!B2.</p>}
      {ref && c && (
        <p className={`sheet-hint ${preview.error ? "warn" : ""}`}>
          {preview.error ?? (preview.value === null ? "Reading…" : <>Shows: <strong>{preview.value || "(empty)"}</strong></>)}
        </p>
      )}
      {ref && c && preview.signIn && <SheetsSignIn kind={preview.signIn} />}
      <p className="sheet-hint">
        {!canConnectSheets()
          ? 'The sheet needs to be shared as "Anyone with the link" (Viewer is enough).'
          : googleState("sheets") === "connected"
            ? "Google Sheets is connected, so any sheet your Google account can open works."
            : 'Sheets shared as "Anyone with the link" work as they are. For private sheets, connect Google Sheets.'}
      </p>
      <div className="button-row">
        <button className="btn primary sm" disabled={!ref || !c || !editable}>
          Show this cell
        </button>
      </div>
    </form>
  );
}

/** Connects Google Sheets (read-only), for cells from private sheets. */
function SheetsSignIn({ kind }: { kind: "connect" | "reconnect" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        className="btn primary sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await connectSheets();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {kind === "reconnect" ? "Reconnect Google Sheets" : "Connect Google Sheets"}
      </button>
      {error && <p className="sheet-hint warn">{error}</p>}
    </div>
  );
}

export const SheetCellInline = createReactInlineContentSpec(
  {
    type: "sheetCell",
    propSchema: {
      sheet: { default: "" },
      gid: { default: "" },
      cell: { default: "" },
    },
    content: "none",
  },
  {
    render: ({ inlineContent, updateInlineContent, editor }) => (
      <SheetCellView
        sheet={inlineContent.props.sheet}
        gid={inlineContent.props.gid}
        cell={inlineContent.props.cell}
        editable={editor.isEditable}
        onChange={(p) => updateInlineContent({ type: "sheetCell", props: p })}
      />
    ),
  },
);
