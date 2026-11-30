// The page body: a Notion-style block editor (BlockNote). Type "/" for block types.
import { useEffect, useRef, useState } from "react";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import type { PartialBlock } from "@blocknote/core";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import { api } from "../lib/api.ts";
import { useStore } from "../store.ts";
import { useTheme } from "./theme.ts";

export function Editor({ pageId }: { pageId: string }) {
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
  return <EditorInner key={pageId} pageId={pageId} initial={content} />;
}

function EditorInner({ pageId, initial }: { pageId: string; initial: unknown[] }) {
  const theme = useTheme();
  const editor = useCreateBlockNote({
    initialContent: initial.length ? (initial as PartialBlock[]) : undefined,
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
      onChange={() => {
        dirty.current = true;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(save, 600);
      }}
    />
  );
}
