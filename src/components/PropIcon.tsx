import {
  AlignLeft,
  CalendarDays,
  CircleChevronDown,
  Hash,
  Link,
  MousePointerClick,
  Paperclip,
  Sigma,
  ArrowUpRight,
  Search,
  Timer,
  Loader,
  SquareCheck,
  Tags,
  Type,
} from "lucide-react";
import type { PropertyType } from "../lib/types.ts";

export function PropIcon({ type, size = 14 }: { type: PropertyType | "title"; size?: number }) {
  const p = { size, strokeWidth: 1.8 };
  switch (type) {
    case "title":
      return <Type {...p} />;
    case "text":
      return <AlignLeft {...p} />;
    case "number":
      return <Hash {...p} />;
    case "select":
      return <CircleChevronDown {...p} />;
    case "multi_select":
      return <Tags {...p} />;
    case "status":
      return <Loader {...p} />;
    case "date":
      return <CalendarDays {...p} />;
    case "checkbox":
      return <SquareCheck {...p} />;
    case "url":
      return <Link {...p} />;
    case "formula":
      return <Sigma {...p} />;
    case "relation":
      return <ArrowUpRight {...p} />;
    case "rollup":
      return <Search {...p} />;
    case "timer":
      return <Timer {...p} />;
    case "files":
      return <Paperclip {...p} />;
    case "button":
      return <MousePointerClick {...p} />;
  }
}
