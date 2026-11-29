// Light / dark / match-the-system appearance, remembered in this browser.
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
