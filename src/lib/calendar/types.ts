export interface CalendarEvent {
  id: string;
  title: string;
  start: string; // "2026-12-01" (all-day) or an ISO date-time
  end: string; // all-day: the day AFTER the last day (like Google); timed: ISO date-time
  allDay: boolean;
  color: string;
  link?: string;
  source: string; // which calendar it came from, for tooltips
}
