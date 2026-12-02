import { Bell, X } from "lucide-react";
import { openFromToast, useToasts } from "../lib/notify.ts";

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  if (!toasts.length) return null;
  return (
    <div className="toasts" role="status">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <Bell size={15} className="toast-icon" />
          <button
            className="toast-text"
            onClick={() => {
              openFromToast(t.pageId);
              dismiss(t.id);
            }}
          >
            <span className="toast-title">{t.title}</span>
            {t.body && <span className="toast-body">{t.body}</span>}
          </button>
          {t.action && (
            <button
              className="toast-action"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="icon-btn sm" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
