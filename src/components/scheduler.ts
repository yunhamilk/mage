// Checks every 30 seconds (and whenever you come back to the app) for reminders and date
// automations that are due, and sets them off. Runs while the app (or website tab) is open;
// the desktop app keeps running in the background when you close its window.
import { notebook } from "../engine/workspace.ts";
import { dueNow } from "../lib/automations.ts";
import { formatDate } from "../lib/dates.ts";
import { notify } from "../lib/notify.ts";
import { runAutomation, useStore } from "../store.ts";

const FIRED_KEY = "firedReminders";

function readFired(): Record<string, number> {
  try {
    return JSON.parse(notebook().storage.local.get(FIRED_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function checkReminders(now = Date.now()) {
  const nb = notebook();
  const fired = readFired();
  const allDayTime = nb.getSetting<string>("reminders.time") ?? "09:00";
  const due = dueNow(useStore.getState().pages, now, fired, allDayTime);
  if (!due.length) return;
  for (const d of due) {
    fired[d.key] = now;
    if (d.kind === "reminder") {
      const prop = d.schema.properties.find((p) => p.id === d.propId);
      const v = String(d.row.props[d.propId] ?? "");
      notify({
        title: d.row.title || "Untitled",
        body: `${prop?.name ?? "Date"}: ${formatDate(v)}${d.database.title ? ` · ${d.database.title}` : ""}`,
        pageId: d.row.id,
      });
    } else if (d.automation) runAutomation(d.automation, d.row.id);
  }
  // Forget ones older than a month so this list doesn't grow forever.
  for (const [k, t] of Object.entries(fired)) if (now - t > 30 * 86_400_000) delete fired[k];
  nb.storage.local.set(FIRED_KEY, JSON.stringify(fired));
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startScheduler() {
  if (timer) return;
  const tick = () => {
    try {
      checkReminders();
    } catch (e) {
      console.error("Reminder check failed", e);
    }
  };
  setTimeout(tick, 2000);
  timer = setInterval(tick, 30_000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && tick());
}
