import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./components/theme.ts";
import "./index.css";
import { App } from "./App.tsx";

// Links between pages ("#/p/<id>") open the page here, never in a new window or the browser.
// The editor never sees these clicks: if it did, it would start placing the cursor in a page
// that's about to close, which can freeze it. So we take the press, then open the page.
const pageLink = (e: Event) => (e.target as Element).closest?.('.bn-container a[href^="#/p/"]');
for (const type of ["pointerdown", "mousedown", "mouseup"]) {
  document.addEventListener(
    type,
    (e) => {
      if (!pageLink(e) || (e as MouseEvent).button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
document.addEventListener(
  "click",
  (e) => {
    const a = pageLink(e);
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur();
    const to = a.getAttribute("href")!.slice(1);
    // Let the editor finish what it's doing before the page changes.
    setTimeout(() => (window.location.hash = to), 0);
  },
  true,
);
const openWindow = window.open.bind(window);
window.open = (url?: string | URL, ...rest) => {
  const s = String(url ?? "");
  if (s.startsWith("#/")) {
    window.location.hash = s.slice(1);
    return null;
  }
  return openWindow(url, ...rest);
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
