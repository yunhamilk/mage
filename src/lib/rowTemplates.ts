// Database templates: a row marked as a template isn't shown in views. "New" can start a row from
// it, copying its properties, icon and page content (like Notion's database templates).
import type { PageMeta, PropertyValue } from "./types.ts";
import { today } from "./dates.ts";

/** Kept in a template row's values. */
export const TEMPLATE_KEY = "$template";

export const isTemplateRow = (p: PageMeta | undefined | null) => p?.props?.[TEMPLATE_KEY] === true;

/** A database's templates, in order. */
export function templatesOf(pages: Record<string, PageMeta>, dbId: string): PageMeta[] {
  return Object.values(pages)
    .filter((p) => p.parentId === dbId && !p.trashedAt && isTemplateRow(p))
    .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
}

/** "Journal {today}" → "Journal Nov 29, 2026" (always with the year, so old pages stay clear). */
export function fillTitle(title: string, day = today()): string {
  if (!/\{today\}/i.test(title)) return title;
  const [y, m, d] = day.split("-").map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return title.replace(/\{today\}/gi, text);
}

/** A new row's starting values from a template; values given in `props` win. */
export function fromTemplate(
  t: PageMeta,
  props: Record<string, PropertyValue>,
  title: string,
): { title: string; icon: string | null; props: Record<string, PropertyValue> } {
  const copied = { ...t.props };
  delete copied[TEMPLATE_KEY];
  return { title: title || fillTitle(t.title), icon: t.icon, props: { ...copied, ...props } };
}
