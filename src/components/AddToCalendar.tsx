import { CalendarPlus } from "lucide-react";
import { MenuItem, Popover, usePopover } from "./Popover.tsx";
import { downloadIcs, googleCalendarUrl } from "../lib/calendar/export.ts";

/** Sends one date to a calendar app, so that app reminds you (Google can also email you). */
export function AddToCalendar({ title, value, remind }: { title: string; value: string; remind?: number | null }) {
  const pop = usePopover();
  return (
    <>
      <button
        className="icon-btn sm add-cal"
        title="Add to a calendar"
        aria-label="Add to a calendar"
        onClick={(e) => pop.toggle(e.currentTarget)}
      >
        <CalendarPlus size={14} />
      </button>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={250} align="end">
          <div className="menu-hint">Add to a calendar</div>
          <MenuItem
            onClick={() => {
              window.open(googleCalendarUrl(title, value), "_blank", "noopener");
              pop.close();
            }}
          >
            Google Calendar
            <span className="menu-desc">It can remind you, including by email</span>
          </MenuItem>
          <MenuItem
            onClick={() => {
              downloadIcs(title, value, remind ?? undefined);
              pop.close();
            }}
          >
            Apple Calendar, Outlook…
            <span className="menu-desc">Downloads an event file with a reminder</span>
          </MenuItem>
        </Popover>
      )}
    </>
  );
}
