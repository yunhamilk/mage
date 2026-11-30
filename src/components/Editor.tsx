// The page body: a Notion-style block editor (BlockNote).
//   "/" opens the block menu (now with Drawing and Link to page)
//   "@" links to another page (these links power backlinks and the graph view)
import { useEffect, useRef, useState } from "react";
import {
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
  type PartialBlock,
} from "@blocknote/core";
import { SuggestionMenu } from "@blocknote/core/extensions";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import { CircleCheck, FileText, Link2, PenTool, Plus } from "lucide-react";
import { api } from "../lib/api.ts";
import { ancestors, displayTitle, useStore } from "../store.ts";
import { useTheme } from "./theme.ts";
import { DrawingBlock } from "./blocks/Drawing.tsx";
import { TaskBlock, defaultTaskDatabase } from "./blocks/Task.tsx";
import { createRowIn } from "./useDatabase.ts";

const schema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, drawing: DrawingBlock(), task: TaskBlock() },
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
      onChange={() => {
        dirty.current = true;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(save, 600);
      }}
    >
      <SuggestionMenuController
        triggerCharacter="/"
        getItems={async (q) => filterSuggestionItems(withExtras(getDefaultReactSlashMenuItems(editor), slashItems(editor)), q)}
      />
      <SuggestionMenuController triggerCharacter="@" getItems={async (q) => pageLinkItems(editor, pageId, q)} />
    </BlockNoteView>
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

function slashItems(editor: Editor): DefaultReactSuggestionItem[] {
  return [
    {
      title: "Task",
      subtext: "A to-do that's also a row in a database",
      aliases: ["todo", "to-do", "task", "action", "database"],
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
      title: "Drawing",
      subtext: "Sketch with your mouse, trackpad or pen",
      aliases: ["draw", "sketch", "canvas", "whiteboard", "pen"],
      group: "Media",
      icon: <PenTool size={18} />,
      onItemClick: () => {
        insertOrUpdateBlockForSlashMenu(editor, { type: "drawing" });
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
