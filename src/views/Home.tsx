import { useMemo } from "react";
import { CalendarDays } from "lucide-react";
import { displayTitle, isRow, useStore } from "../store.ts";
import { PageIcon } from "../components/PageIcon.tsx";
import { upcoming } from "../lib/query.ts";
import { dayOf, relativeDay, today } from "../lib/dates.ts";
import { pageHref } from "../lib/router.ts";
import type { DatabaseSchema, PageMeta } from "../lib/types.ts";
import { eventDays, eventTime, useCalendarEvents } from "../components/useCalendar.ts";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** Marks a task finished: its status goes to the first "done" option, or its checkbox is ticked. */
function markDone(row: PageMeta, schema: DatabaseSchema) {
  const status = schema.properties.find((p) => p.type === "status");
  const done = status?.options?.find((o) => o.group === "done");
  if (status && done) {
    useStore.getState().update(row.id, { props: { ...row.props, [status.id]: done.id } });
    return;
  }
  const box = schema.properties.find((p) => p.type === "checkbox");
  if (box) useStore.getState().update(row.id, { props: { ...row.props, [box.id]: true } });
}

export function Home() {
  const pages = useStore((s) => s.pages);
  const t = today();
  const due = useMemo(() => upcoming(Object.values(pages), 7, t), [pages, t]);
  const { events, connected, error } = useCalendarEvents(t, t);
  const todays = events
    .filter((e) => eventDays(e).includes(t))
    .sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || a.start.localeCompare(b.start));
  const recent = useMemo(
    () =>
      Object.values(pages)
        .filter((p) => !p.trashedAt)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 8),
    [pages],
  );

  return (
    <div className="home">
      <h1 className="home-title">{greeting()}</h1>
      <p className="home-date">
        {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
      </p>

      <div className="home-columns">
        <section className="home-section">
          <h2>Today's calendar</h2>
          {!connected ? (
            <p className="muted">
              <a className="link" href="#/settings">Connect a calendar</a> to see your events here.
            </p>
          ) : error ? (
            <p className="muted">{error}</p>
          ) : todays.length ? (
            <ul className="home-list">
              {todays.map((e) => (
                <li key={e.id}>
                  <a className="home-item" href={e.link} target="_blank" rel="noreferrer">
                    <span className="cal-dot" style={{ background: e.color }} />
                    <span className="home-when">{eventTime(e) ?? "All day"}</span>
                    <span className="home-name">{e.title}</span>
                    <CalendarDays size={14} className="muted" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing on your calendar today.</p>
          )}
        </section>

        <section className="home-section">
          <h2>Due soon</h2>
          {due.length ? (
            <ul className="home-list">
              {due.map(({ row, database, date }) => (
                <li key={row.id} className="home-item">
                  <input
                    type="checkbox"
                    className="checkbox"
                    title="Mark as done"
                    onChange={() => markDone(row, database.schema!)}
                  />
                  <span className={`home-when ${dayOf(date) < t ? "overdue" : ""}`}>{relativeDay(date, t)}</span>
                  <a className="home-name" href={pageHref(row.id)}>
                    {displayTitle(row)}
                  </a>
                  <a className="home-db" href={pageHref(database.id)}>
                    <PageIcon page={database} /> {displayTitle(database)}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing due in the next 7 days.</p>
          )}
        </section>
      </div>

      <section className="home-section">
        <h2>Recently edited</h2>
        <div className="recent-grid">
          {recent.map((p) => (
            <a key={p.id} className="recent-card" href={pageHref(p.id)}>
              <span className="recent-icon"><PageIcon page={p} size={22} /></span>
              <span className="recent-title">{displayTitle(p)}</span>
              {isRow(p, pages) && <span className="recent-sub">in {displayTitle(pages[p.parentId!])}</span>}
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
