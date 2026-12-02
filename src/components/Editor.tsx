// The page body: a Notion-style block editor (BlockNote).
//   "/" opens the block menu (now with Drawing and Link to page)
//   "@" links to another page (these links power backlinks and the graph view)
import { useEffect, useRef, useState } from "react";
import {
  BlockColorsItem,
  DragHandleMenu,
  RemoveBlockItem,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  TableColumnHeaderItem,
  TableRowHeaderItem,
  getDefaultReactSlashMenuItems,
  useBlockNoteEditor,
  useComponentsContext,
  useCreateBlockNote,
  useDictionary,
  useExtensionState,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
  type PartialBlock,
} from "@blocknote/core";
import { SideMenuExtension, SuggestionMenu } from "@blocknote/core/extensions";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import { CircleCheck, FileSpreadsheet, FileText, Link2, ListChecks, MousePointerClick, PenTool, Plus, Sigma, Table2, TableProperties } from "lucide-react";
import { api } from "../lib/api.ts";
import { ancestors, displayTitle, useStore } from "../store.ts";
import { useTheme } from "./theme.ts";
import { DrawingBlock, openDrawingWhenShown } from "./blocks/Drawing.tsx";
import { TaskBlock, defaultTaskDatabase } from "./blocks/Task.tsx";
import { ButtonBlock } from "./blocks/Button.tsx";
import { InlineDatabaseBlock } from "./blocks/InlineDatabase.tsx";
import { SheetBlock, SheetCellInline } from "./blocks/Sheet.tsx";
import { TEMPLATES } from "../lib/templates.ts";
import { createRowIn } from "./useDatabase.ts";
import { editorPage, setEditorPage } from "./editorPage.ts";
import { askMoveTo, editorDropSpot, editorShown, endBlockDrag, startBlockDrag, useBlockDropZone } from "./blockDrag.ts";

const schema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    drawing: DrawingBlock(),
    task: TaskBlock(),
    database: InlineDatabaseBlock(),
    button: ButtonBlock(),
    sheet: SheetBlock(),
  },
  inlineContentSpecs: { ...defaultInlineContentSpecs, sheetCell: SheetCellInline },
});
type Editor = typeof schema.BlockNoteEditor;

export function Editor({ pageId, readOnly = false }: { pageId: string; readOnly?: boolean }) {
  const [content, setContent] = useState<unknown[] | null>(null);
  useEffect(() => {
    let live = true;
    setContent(null);
    api
      .getContent(pageId)
      .then((c) => live && setContent(c))
      .catch(() => live && setContent([]));
    return () => {
      live = false;
    };
  }, [pageId]);
  if (!content) return <div className="editor-loading" />;
  return <EditorInner key={pageId} pageId={pageId} initial={content} readOnly={readOnly} />;
}

function EditorInner({ pageId, initial, readOnly }: { pageId: string; initial: unknown[]; readOnly: boolean }) {
  const theme = useTheme();
  const editor = useCreateBlockNote({
    schema,
    initialContent: initial.length ? (initial as PartialBlock<typeof schema.blockSchema>[]) : undefined,
    uploadFile: (file) => api.upload(file),
    // Images are stored as "notebook://uploads/…"; this turns them into something the page can show.
    resolveFileUrl: (url) => api.resolveFileUrl(url),
  });

  setEditorPage(editor, pageId);

  // The editor's starting cursor goes on the first thing in the page. When that's a drawing,
  // picture or other block without text, it starts out picked (and shows highlighted as soon as you
  // do anything); start on the first line of text instead.
  useEffect(() => {
    try {
      if (!(editor.prosemirrorState.selection as { node?: unknown }).node) return;
      const first = firstTextBlock(editor.document as TextBlockLike[]);
      if (first) editor.setTextCursorPosition(first, "start");
    } catch {
      /* nothing to move */
    }
  }, [editor]);

  // The page is open: blocks moved into it or out of it go through this editor (blockDrag.ts), and
  // a block dragged from another page (opened by holding it over this one in the sidebar) can be
  // dropped between its lines.
  useEffect(() => editorShown(editor, pageId), [editor, pageId]);
  const dropZone = useBlockDropZone((_under, d, e) => editorDropSpot(editor, d, e));
  useEffect(() => {
    dropZone((editor.domElement?.closest(".page-body") as HTMLElement | null) ?? null);
  }, [editor, dropZone]);

  // Dragging a block by its ⠿ handle: remember which blocks, so a database can take them
  // (components/blockDrag.ts). Several selected blocks move together.
  useEffect(() => {
    const onStart = (e: DragEvent) => {
      if (!(e.target as Element | null)?.closest?.(".bn-side-menu")) return;
      const block = editor.getExtension(SideMenuExtension)?.store.state?.block;
      if (!block) return;
      const chosen = editor.getSelection()?.blocks ?? [];
      const ids = chosen.length > 1 && chosen.some((b) => b.id === block.id) ? chosen.map((b) => b.id) : [block.id];
      startBlockDrag({ editor, ids, pageId });
    };
    const onEnd = () => endBlockDrag();
    document.addEventListener("dragstart", onStart, true);
    document.addEventListener("dragend", onEnd, true);
    return () => {
      document.removeEventListener("dragstart", onStart, true);
      document.removeEventListener("dragend", onEnd, true);
    };
  }, [editor, pageId]);
  // Save a moment after you stop typing, and right away when leaving the page.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const save = () => {
    if (!dirty.current) return;
    dirty.current = false;
    api
      .setContent(pageId, editor.document)
      .catch(() => useStore.getState().setError("Couldn't save your last change."));
  };
  useEffect(() => {
    const onUnload = () => save();
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      if (timer.current) clearTimeout(timer.current);
      save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <BlockNoteView
      editor={editor}
      theme={theme}
      editable={!readOnly}
      slashMenu={false}
      sideMenu={false}
      onChange={() => {
        dirty.current = true;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(save, 600);
      }}
    >
      <SuggestionMenuController
        triggerCharacter="/"
        getItems={async (q) => filterSuggestionItems(withExtras(getDefaultReactSlashMenuItems(editor), slashItems(editor, pageId)), q)}
      />
      <SuggestionMenuController triggerCharacter="@" getItems={async (q) => pageLinkItems(editor, pageId, q)} />
      <SideMenuController sideMenu={(props) => <SideMenu {...props} dragHandleMenu={DragMenu} />} />
    </BlockNoteView>
  );
}

type TextBlockLike = { id: string; content?: unknown; children?: TextBlockLike[] };
/** The first block you can type in (a paragraph, heading, list item…), at any depth. */
function firstTextBlock(blocks: TextBlockLike[]): string | null {
  for (const b of blocks) {
    if (Array.isArray(b.content)) return b.id;
    const inner = firstTextBlock(b.children ?? []);
    if (inner) return inner;
  }
  return null;
}

/** The ⠿ menu: BlockNote's own items, plus Move to… (blockDrag.ts). */
function DragMenu() {
  const dict = useDictionary();
  return (
    <DragHandleMenu>
      <RemoveBlockItem>{dict.drag_handle.delete_menuitem}</RemoveBlockItem>
      <BlockColorsItem>{dict.drag_handle.colors_menuitem}</BlockColorsItem>
      <MoveToItem />
      <TableRowHeaderItem>{dict.drag_handle.header_row_menuitem}</TableRowHeaderItem>
      <TableColumnHeaderItem>{dict.drag_handle.header_column_menuitem}</TableColumnHeaderItem>
    </DragHandleMenu>
  );
}

function MoveToItem() {
  const Components = useComponentsContext()!;
  const editor = useBlockNoteEditor<any, any, any>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const block = useExtensionState(SideMenuExtension, { editor, selector: (s) => s?.block });
  if (!block || editor.isEditable === false) return null;
  return (
    <Components.Generic.Menu.Item
      className="bn-menu-item"
      onClick={() => {
        const chosen = editor.getSelection()?.blocks ?? [];
        const ids = chosen.length > 1 && chosen.some((b) => b.id === block.id) ? chosen.map((b) => b.id) : [block.id];
        askMoveTo({ editor, ids, pageId: editorPage(editor) });
      }}
    >
      Move to…
    </Components.Generic.Menu.Item>
  );
}

/** Puts each extra item at the end of its group, so the menu's group headings stay together. */
function withExtras(items: DefaultReactSuggestionItem[], extras: DefaultReactSuggestionItem[]) {
  const out = [...items];
  for (const extra of extras) {
    let at = -1;
    out.forEach((it, i) => it.group === extra.group && (at = i));
    out.splice(at < 0 ? out.length : at + 1, 0, extra);
  }
  return out;
}

/** Makes a new database inside this page (from a template) and puts it in the page. */
function insertDatabase(editor: Editor, here: string, templateId: string) {
  const t = TEMPLATES.find((x) => x.id === templateId)!;
  const { page, rows } = t.build();
  const { create } = useStore.getState();
  const db = create({ ...page, parentId: here, title: page.title || "" });
  for (const r of rows) create(r);
  insertOrUpdateBlockForSlashMenu(editor, { type: "database", props: { dbId: db.id } });
}

function slashItems(editor: Editor, here: string): DefaultReactSuggestionItem[] {
  return [
    {
      title: "Database",
      subtext: "A table in this page; switch to board, calendar or gallery",
      aliases: ["database", "table", "db", "inline", "board", "spreadsheet"],
      group: "Databases",
      icon: <Table2 size={18} />,
      onItemClick: () => insertDatabase(editor, here, "empty"),
    },
    {
      title: "To-do list database",
      subtext: "Tasks with status, due date and priority, in this page",
      aliases: ["todo", "tasks", "database"],
      group: "Databases",
      icon: <ListChecks size={18} />,
      onItemClick: () => insertDatabase(editor, here, "todo"),
    },
    {
      title: "Linked database",
      subtext: "Show a database you already have, here",
      aliases: ["linked", "view", "existing", "database"],
      group: "Databases",
      icon: <TableProperties size={18} />,
      onItemClick: () => {
        insertOrUpdateBlockForSlashMenu(editor, { type: "database", props: { dbId: "" } });
      },
    },
    {
      title: "Google Sheet",
      subtext: "A spreadsheet from Google Sheets you can edit right here",
      aliases: ["sheet", "sheets", "google", "spreadsheet", "excel", "embed"],
      group: "Google Sheets",
      icon: <FileSpreadsheet size={18} />,
      onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "sheet", props: { url: "" } }),
    },
    {
      title: "Google Sheets cell",
      subtext: "One cell's value in your text, kept up to date",
      aliases: ["cell", "sheet", "sheets", "google", "value", "live", "number", "spreadsheet"],
      group: "Google Sheets",
      icon: <Sigma size={18} />,
      onItemClick: () => editor.insertInlineContent([{ type: "sheetCell", props: { sheet: "", gid: "", cell: "" } }, " "]),
    },
    {
      title: "Task",
      subtext: "A to-do that's also a row in a database",
      aliases: ["todo", "to-do", "task", "action"],
      group: "Basic blocks",
      icon: <CircleCheck size={18} />,
      onItemClick: () => {
        // With a usual database chosen, make the row right away; otherwise the block asks which one.
        const db = defaultTaskDatabase();
        const rowId = db ? createRowIn(db, {}, "").id : "";
        insertOrUpdateBlockForSlashMenu(editor, { type: "task", props: { rowId } });
      },
    },
    {
      title: "Button",
      subtext: "One click adds a page to a database, from a template",
      aliases: ["button", "template", "quick", "add"],
      group: "Basic blocks",
      icon: <MousePointerClick size={18} />,
      onItemClick: () => {
        insertOrUpdateBlockForSlashMenu(editor, { type: "button" });
      },
    },
    {
      title: "Drawing",
      subtext: "Sketch with your mouse, trackpad or pen, and add pictures",
      aliases: ["draw", "sketch", "canvas", "whiteboard", "pen"],
      group: "Media",
      icon: <PenTool size={18} />,
      onItemClick: () => {
        // Opens the drawing window straight away.
        const block = insertOrUpdateBlockForSlashMenu(editor, { type: "drawing" });
        openDrawingWhenShown(block.id);
      },
    },
    {
      title: "Link to page",
      subtext: "Link to another page (or type @)",
      aliases: ["mention", "page", "link", "@"],
      group: "Basic blocks",
      icon: <Link2 size={18} />,
      onItemClick: () => editor.getExtension(SuggestionMenu)?.openSuggestionMenu("@"),
    },
  ];
}

/** The "@" menu: pages to link to, plus "New page …" to make one on the spot. */
function pageLinkItems(editor: Editor, here: string, q: string): DefaultReactSuggestionItem[] {
  const { pages, create } = useStore.getState();
  const query = q.trim().toLowerCase();
  const matches = Object.values(pages)
    .filter((p) => !p.trashedAt && p.id !== here && displayTitle(p).toLowerCase().includes(query))
    .sort((a, b) => {
      const as = displayTitle(a).toLowerCase().startsWith(query) ? 0 : 1;
      const bs = displayTitle(b).toLowerCase().startsWith(query) ? 0 : 1;
      return as - bs || b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, 8);
  const link = (id: string, title: string) =>
    editor.insertInlineContent([{ type: "link", href: `#/p/${id}`, content: title }, " "]);
  const items: DefaultReactSuggestionItem[] = matches.map((p) => ({
    title: displayTitle(p),
    subtext: ancestors(pages, p.id).map(displayTitle).join(" / ") || undefined,
    icon: p.icon ? <span className="menu-emoji">{p.icon}</span> : <FileText size={18} />,
    onItemClick: () => link(p.id, displayTitle(p)),
  }));
  if (q.trim() && !matches.some((p) => displayTitle(p).toLowerCase() === query)) {
    items.push({
      title: `New page "${q.trim()}"`,
      subtext: "Make it inside this page and link to it",
      icon: <Plus size={18} />,
      onItemClick: () => {
        const p = create({ parentId: here, title: q.trim() });
        link(p.id, q.trim());
      },
    });
  }
  return items;
}

/** A read-only view of some page content (used to preview earlier versions). */
export function BlocksPreview({ content }: { content: unknown[] }) {
  const theme = useTheme();
  const editor = useCreateBlockNote({
    schema,
    initialContent: content.length ? (content as PartialBlock<typeof schema.blockSchema>[]) : undefined,
    resolveFileUrl: (url) => api.resolveFileUrl(url),
  });
  return <BlockNoteView editor={editor} theme={theme} editable={false} />;
}
