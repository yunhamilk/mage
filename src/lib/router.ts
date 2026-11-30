// A tiny router: the part of the URL after # says what to show.
//   #/            → Home
//   #/p/<id>      → a page or database
//   #/trash       → Trash
//   #/settings    → Settings
//   #/graph       → the graph view (?focus=<id> centers on a page)
import { useSyncExternalStore } from "react";

export type Route =
  | { name: "home" }
  | { name: "page"; id: string }
  | { name: "trash" }
  | { name: "settings"; query: URLSearchParams }
  | { name: "graph"; focus: string | null }
  | { name: "all" };

export function parseRoute(hash: string): Route {
  const [path, qs] = hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "p" && parts[1]) return { name: "page", id: parts[1] };
  if (parts[0] === "trash") return { name: "trash" };
  if (parts[0] === "all") return { name: "all" };
  if (parts[0] === "graph") return { name: "graph", focus: new URLSearchParams(qs ?? "").get("focus") };
  if (parts[0] === "settings") return { name: "settings", query: new URLSearchParams(qs ?? "") };
  return { name: "home" };
}

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  // Parse once per hash change.
  return parseRoute(hash);
}

export function navigate(to: string) {
  window.location.hash = to;
}

export const pageHref = (id: string) => `#/p/${id}`;
