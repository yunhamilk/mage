import { FileText, Layers, Table2 } from "lucide-react";
import type { PageMeta } from "../lib/types.ts";

/** A page's emoji, or a plain line icon when it doesn't have one. */
export function PageIcon({ page, size = 16 }: { page: PageMeta; size?: number }) {
  if (page.icon) return <span className="page-emoji">{page.icon}</span>;
  const Icon = page.schema?.sources ? Layers : page.kind === "database" ? Table2 : FileText;
  return <Icon size={size} strokeWidth={1.7} className="page-glyph" />;
}
