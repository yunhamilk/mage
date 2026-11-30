// Shared filter values: e.g. "Current project = Finals". Filters in any view can use one, and
// changing it once changes every view that uses it.
import { useSyncExternalStore } from "react";
import { notebook } from "../engine/workspace.ts";

export interface SharedValue {
  id: string;
  name: string;
  value: string;
}

const listeners = new Set<() => void>();
let version = 0;

export const sharedValues = (): SharedValue[] => {
  try {
    return notebook().getSetting<SharedValue[]>("filters.shared") ?? [];
  } catch {
    return [];
  }
};

export const setSharedValues = (list: SharedValue[]) => {
  notebook().setSetting("filters.shared", list);
  version++;
  listeners.forEach((l) => l());
};

export const sharedValueMap = () => Object.fromEntries(sharedValues().map((v) => [v.id, v.value]));

/** Re-renders when any shared value changes; returns a number that changes with them. */
export function useSharedValuesVersion() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
}
