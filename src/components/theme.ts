// Light / dark / match-the-system appearance, and the text size, remembered on this device.
import { useSyncExternalStore } from "react";

export type ThemePref = "system" | "light" | "dark";
const KEY = "notebook.theme";
const listeners = new Set<() => void>();
const media = window.matchMedia("(prefers-color-scheme: dark)");

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function resolved(): "light" | "dark" {
  const pref = getThemePref();
  return pref === "system" ? (media.matches ? "dark" : "light") : pref;
}

function apply() {
  const pref = getThemePref();
  if (pref === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", pref);
  listeners.forEach((l) => l());
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* ignore */
  }
  apply();
}

media.addEventListener("change", apply);
apply();

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useTheme(): "light" | "dark" {
  return useSyncExternalStore(subscribe, resolved);
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, getThemePref);
}

// ---------- text size ----------
// Every text size in the app is measured against the page's base size (rem), so changing that one
// number makes all text bigger or smaller together: page text, databases, the sidebar, menus.

export const TEXT_SIZES = [
  { pct: 90, label: "Small" },
  { pct: 100, label: "Default" },
  { pct: 112.5, label: "Large" },
  { pct: 125, label: "Extra large" },
] as const;
const SIZE_KEY = "notebook.textSize";
const sizeListeners = new Set<() => void>();

export function getTextSize(): number {
  try {
    const v = Number(localStorage.getItem(SIZE_KEY));
    return TEXT_SIZES.some((s) => s.pct === v) ? v : 100;
  } catch {
    return 100;
  }
}

function applyTextSize() {
  const pct = getTextSize();
  if (pct === 100) document.documentElement.style.removeProperty("font-size");
  else document.documentElement.style.fontSize = `${pct}%`;
  sizeListeners.forEach((l) => l());
}

export function setTextSize(pct: number) {
  try {
    if (pct === 100) localStorage.removeItem(SIZE_KEY);
    else localStorage.setItem(SIZE_KEY, String(pct));
  } catch {
    /* ignore */
  }
  applyTextSize();
}

applyTextSize();

export function useTextSize(): number {
  return useSyncExternalStore((cb) => {
    sizeListeners.add(cb);
    return () => sizeListeners.delete(cb);
  }, getTextSize);
}
