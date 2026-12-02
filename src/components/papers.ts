// Your own drawing papers and the paper for all drawings, kept in the notebook's settings (so they
// sync between devices). See lib/paper.ts.
import { useSyncExternalStore } from "react";
import { notebook } from "../engine/workspace.ts";
import { DEFAULT_PAPER, cleanPaper, type Paper } from "../lib/paper.ts";

const LIST = "drawing.papers";
const DEFAULT = "drawing.paper";

export function customPapers(): Paper[] {
  const v = notebook().getSetting<unknown[]>(LIST);
  return Array.isArray(v) ? v.map(cleanPaper).filter((p): p is Paper => !!p) : [];
}

/** The paper for every drawing that hasn't picked its own. */
export const defaultPaperId = () => notebook().getSetting<string>(DEFAULT) || DEFAULT_PAPER;
export const setDefaultPaper = (id: string) => notebook().setSetting(DEFAULT, id);

/** Adds or updates one of your papers. */
export function savePaper(p: Paper) {
  const list = customPapers();
  notebook().setSetting(LIST, list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]);
}

/** Deletes one of your papers. Pages using it show blank paper. */
export function deletePaper(id: string) {
  notebook().setSetting(
    LIST,
    customPapers().filter((p) => p.id !== id),
  );
  if (defaultPaperId() === id) setDefaultPaper(DEFAULT_PAPER);
}

let cache: { key: string; value: { custom: Paper[]; defaultId: string } } | null = null;
function snapshot() {
  const nb = notebook();
  const key = JSON.stringify([nb.getSetting(LIST), nb.getSetting(DEFAULT)]);
  if (cache?.key !== key) cache = { key, value: { custom: customPapers(), defaultId: defaultPaperId() } };
  return cache.value;
}

/** Your papers and the paper for all drawings, kept up to date (here and from other devices). */
export function usePapers(): { custom: Paper[]; defaultId: string } {
  return useSyncExternalStore((cb) => {
    const off = notebook().subscribe(() => cb());
    return () => void off();
  }, snapshot);
}
