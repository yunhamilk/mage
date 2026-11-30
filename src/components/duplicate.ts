// Duplicate a page, row or database with everything inside it (sub-pages, rows, page text).
// Names stay the same unless Settings → "Add (copy) to duplicated names" is on.
import { notebook } from "../engine/workspace.ts";
import { useStore } from "../store.ts";
import type { PageMeta, PropertyValue } from "../lib/types.ts";
import { pageHref } from "../lib/router.ts";

export function duplicate(id: string, open = false): string | null {
  const nb = notebook();
  const root = nb.getPage(id);
  if (!root) return null;
  const all = nb.listPages().filter((p) => !p.trashedAt);
  // Everything inside the page, so links between copied rows can point at the copies.
  const inside: PageMeta[] = [];
  const walk = (pid: string) => {
    for (const c of all.filter((p) => p.parentId === pid)) {
      inside.push(c);
      walk(c.id);
    }
  };
  walk(id);
  const newIds = new Map([root, ...inside].map((p) => [p.id, crypto.randomUUID()]));
  const remap = (v: PropertyValue): PropertyValue => (Array.isArray(v) ? v.map((x) => newIds.get(x) ?? x) : v);
  const suffix = nb.getSetting<boolean>("duplicate.addCopy") === true;
  const copies = [root, ...inside].map((p) => ({
    id: newIds.get(p.id)!,
    parentId: p.id === root.id ? p.parentId : newIds.get(p.parentId!) ?? p.parentId,
    kind: p.kind,
    title: p.id === root.id && suffix ? `${p.title || "Untitled"} (copy)` : p.title,
    icon: p.icon,
    // Two-way links to other databases would get out of step, so copied relations are one-way.
    schema: p.schema
      ? {
          ...p.schema,
          properties: p.schema.properties.map((x) =>
            x.type === "relation" && x.relation && !newIds.has(x.relation.databaseId)
              ? { ...x, relation: { databaseId: x.relation.databaseId } }
              : x.type === "relation" && x.relation
                ? { ...x, relation: { ...x.relation, databaseId: newIds.get(x.relation.databaseId)! } }
                : x,
          ),
        }
      : null,
    props: Object.fromEntries(Object.entries(p.props).map(([k, v]) => [k, remap(v)])),
    content: nb.getContent(p.id) ?? [],
    position: p.id === root.id ? p.position + 0.001 : p.position,
  }));
  nb.createMany(copies);
  useStore.setState({ pages: Object.fromEntries(nb.listPages().map((p) => [p.id, p])) });
  const made = newIds.get(root.id)!;
  if (open) window.location.hash = pageHref(made).slice(1);
  return made;
}
