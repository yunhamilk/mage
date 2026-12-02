// Notifications: a small message in the corner of the app, plus a system notification
// (macOS / Windows notification center) when you've allowed them.
import { create } from "zustand";
import { desktopBridge } from "../engine/desktopStorage.ts";

export interface Toast {
  id: string;
  title: string;
  body?: string;
  pageId?: string;
  /** A button on the in-app message (e.g. Undo). */
  action?: { label: string; run: () => void };
}

export const useToasts = create<{ toasts: Toast[]; dismiss: (id: string) => void }>((set) => ({
  toasts: [],
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const canNotify = () => typeof window !== "undefined" && "Notification" in window;

export function notificationPermission(): NotificationPermission | "unsupported" {
  return canNotify() ? Notification.permission : "unsupported";
}

export async function askNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!canNotify()) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  return Notification.requestPermission();
}

function open(pageId?: string) {
  window.focus();
  desktopBridge()?.show?.();
  if (pageId) window.location.hash = `/p/${pageId}`;
}

/** Shows a message in the app (and, unless `inAppOnly`, as a computer notification when allowed). Returns its id. */
export function notify(n: Omit<Toast, "id">, { inAppOnly = false }: { inAppOnly?: boolean } = {}): string {
  const toast = { ...n, id: crypto.randomUUID() };
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-4), toast] }));
  setTimeout(() => useToasts.getState().dismiss(toast.id), n.action ? 10_000 : inAppOnly ? 6_000 : 12_000);
  if (!inAppOnly && canNotify() && Notification.permission === "granted") {
    try {
      const sys = new Notification(n.title || "Mage", { body: n.body, tag: toast.id });
      sys.onclick = () => {
        open(n.pageId);
        sys.close();
      };
    } catch {
      /* some browsers only allow notifications from a service worker; the in-app one still shows */
    }
  }
  return toast.id;
}

export const openFromToast = open;
