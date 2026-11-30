// Desktop app: add private calendar links (Google's "Secret address in iCal format",
// Apple iCloud's public calendar link, Outlook's ICS link…).
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { calendarLinks, setCalendarLinks, type CalendarLink } from "../lib/calendar/links.ts";
import { refreshCalendars } from "../components/useCalendar.ts";

const COLORS = ["#4285f4", "#0b8043", "#d50000", "#f4511e", "#8e24aa", "#f6bf26", "#039be5", "#616161"];

export function CalendarLinks() {
  const [links, setLinks] = useState<CalendarLink[]>(calendarLinks);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const save = (next: CalendarLink[]) => {
    setLinks(next);
    setCalendarLinks(next);
    refreshCalendars();
  };
  const valid = /^(https?|webcal):\/\/\S+$/i.test(url.trim());

  return (
    <div className="cal-source">
      <h3>Calendar links</h3>
      {links.length > 0 && (
        <ul className="cal-list">
          {links.map((l) => (
            <li key={l.id} className="link-row">
              <input
                type="color"
                className="color-dot"
                value={l.color}
                title="Color"
                onChange={(e) => save(links.map((x) => (x.id === l.id ? { ...x, color: e.target.value } : x)))}
              />
              <span className="link-name">{l.name}</span>
              <button className="icon-btn sm" aria-label="Remove" onClick={() => save(links.filter((x) => x.id !== l.id))}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <details className="howto">
        <summary>Where do I find my Google Calendar's private link?</summary>
        <ol className="steps">
          <li>
            Open{" "}
            <a className="link" href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">
              Google Calendar settings
            </a>{" "}
            on a computer.
          </li>
          <li>On the left, under <em>Settings for my calendars</em>, click the calendar.</li>
          <li>
            Scroll to <em>Integrate calendar</em> and copy <em>Secret address in iCal format</em>.
          </li>
        </ol>
        <p className="muted small">Keep this link private: anyone who has it can see that calendar.</p>
      </details>
      <div className="form inline-form">
        <input className="input" placeholder="Name (e.g. Personal)" value={name} onChange={(e) => setName(e.target.value)} />
        <input
          className="input"
          placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button
          className="btn primary"
          disabled={!valid}
          onClick={() => {
            save([
              ...links,
              {
                id: crypto.randomUUID(),
                name: name.trim() || "Calendar",
                url: url.trim().replace(/^webcal:/i, "https:"),
                color: COLORS[links.length % COLORS.length],
              },
            ]);
            setName("");
            setUrl("");
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}
