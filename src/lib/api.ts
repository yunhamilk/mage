// What the screens call to read and change pages. It used to talk to a server; now it talks to
// the notebook engine running right here (src/engine), so it works the same in the browser and the
// desktop app. The functions stay async so a server could come back later without UI changes.
import type { NewPage, PageMeta, PagePatch } from "./types.ts";
import { notebook } from "../engine/workspace.ts";

const run = async <T>(fn: () => T): Promise<T> => fn();

export const api = {
  listPages: () => run(() => notebook().listPages()),
  createPage: (p: NewPage) => run(() => notebook().createPage(p)),
  updatePage: (id: string, patch: PagePatch) =>
    run(() => {
      const page = notebook().updatePage(id, patch);
      if (!page) throw new Error("Page not found");
      return page as PageMeta;
    }),
  getContent: (id: string) => run(() => notebook().getContent(id) ?? []),
  setContent: (id: string, content: unknown[]) => run(() => ({ ok: notebook().setContent(id, content) })),
  trash: (id: string) => run(() => ({ ids: notebook().trashPage(id) })),
  restore: (id: string) => run(() => ({ ids: notebook().restorePage(id) })),
  purge: (id: string) => run(() => ({ ids: notebook().deletePage(id) })),
  importPages: (pages: NewPage[]) => run(() => ({ count: notebook().createMany(pages) })),
  search: (q: string) => run(() => notebook().search(q)),

  /** Saves an image or PDF next to the notebook; returns the address to put in the page. */
  upload: (file: File) => notebook().putFile(file, file.name.split(".").pop() ?? file.type.split("/")[1] ?? "bin"),
  resolveFileUrl: (url: string) => notebook().resolveFileUrl(url),
};
