import { Search, X } from 'lucide-react';
import { eventTimeMs } from '../services/events';

// Basic filters for a club's Events tab: search plus a date filter.
export const NO_EVENT_FILTER = { q: '', when: 'all', date: '' };

const DAY = 24 * 60 * 60 * 1000;
const startOfDay = (ms) => new Date(ms).setHours(0, 0, 0, 0);

// upcoming = the list of upcoming events (the "today/week/month" choices only apply there);
// the search and "pick a date" apply to past events too.
export function matchesEventFilter(ev, f, { upcoming = true } = {}) {
  const q = f.q.trim().toLowerCase();
  if (q && ![ev.title, ev.location, ev.description].some((v) => (v || '').toLowerCase().includes(q))) return false;
  const t = eventTimeMs(ev.dateTime);
  const today = startOfDay(Date.now());
  if (f.when === 'date') {
    if (!f.date) return true;
    const [y, m, d] = f.date.split('-').map(Number);
    return startOfDay(t) === new Date(y, m - 1, d).getTime();
  }
  if (!upcoming || f.when === 'all') return true;
  if (f.when === 'today') return startOfDay(t) === today;
  if (f.when === 'week') return t < today + 7 * DAY;
  if (f.when === 'month') {
    const now = new Date();
    const d = new Date(t);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }
  return true;
}

export const isFiltering = (f) => !!f.q.trim() || f.when !== 'all';

export default function EventFilters({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="event-filters" role="group" aria-label="Filter events">
      <label className="event-filter-search">
        <span className="sr-only">Search events</span>
        <Search size={15} aria-hidden="true" />
        <input
          type="search"
          placeholder="Search events"
          value={value.q}
          onChange={(e) => set({ q: e.target.value })}
        />
      </label>
      <label>
        <span className="sr-only">When</span>
        <select value={value.when} onChange={(e) => set({ when: e.target.value })}>
          <option value="all">Any date</option>
          <option value="today">Today</option>
          <option value="week">Next 7 days</option>
          <option value="month">This month</option>
          <option value="date">Pick a date...</option>
        </select>
      </label>
      {value.when === 'date' && (
        <label>
          <span className="sr-only">Date</span>
          <input type="date" value={value.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
      )}
      {isFiltering(value) && (
        <button type="button" className="link-button event-filter-clear" onClick={() => onChange(NO_EVENT_FILTER)}>
          <X size={14} aria-hidden="true" /> Clear
        </button>
      )}
    </div>
  );
}
