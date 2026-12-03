import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Ban } from 'lucide-react';
import useMyRsvps from '../hooks/useMyRsvps';
import { getEventsByIds, isCancelled, eventTimeMs, forgetCachedEvent } from '../services/events';

// "Your RSVPs" on the Clubs page: upcoming events you said you're going to (and ones that
// got cancelled, so you know). Returns null when there's nothing, so the section hides.
export function useUpcomingRsvps() {
  const myRsvps = useMyRsvps();
  const [events, setEvents] = useState([]);
  const ids = [...myRsvps.values()].filter((r) => r.status === 'going').map((r) => r.eventId).filter(Boolean);
  const key = ids.sort().join(',');
  useEffect(() => {
    let active = true;
    // Re-read the events whenever your RSVPs change, so an edit or cancellation shows up.
    ids.forEach(forgetCachedEvent);
    getEventsByIds(ids).then((list) => {
      if (!active) return;
      const today = new Date().setHours(0, 0, 0, 0);
      setEvents(list.filter((e) => eventTimeMs(e.dateTime) >= today).sort((a, b) => eventTimeMs(a.dateTime) - eventTimeMs(b.dateTime)));
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return events;
}

export default function YourRsvps({ events, clubNames = {} }) {
  if (!events.length) return null;
  return (
    <ul className="your-rsvps">
      {events.map((ev) => {
        const d = new Date(eventTimeMs(ev.dateTime));
        return (
          <li key={ev.id} className={`your-rsvp${isCancelled(ev) ? ' cancelled' : ''}`}>
            <div className="your-rsvp-date" aria-hidden="true">
              <span>{d.toLocaleDateString([], { month: 'short' })}</span>
              <b>{d.getDate()}</b>
            </div>
            <div className="your-rsvp-main">
              <Link to={`/clubs/${ev.clubId}`} className="your-rsvp-title">
                {ev.title}
              </Link>
              <div className="pw-sub">
                {d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                {ev.location ? ` · ${ev.location}` : ''}
                {clubNames[ev.clubId] ? ` · ${clubNames[ev.clubId]}` : ''}
              </div>
            </div>
            {isCancelled(ev) ? (
              <span className="event-tag cancelled">
                <Ban size={12} aria-hidden="true" /> Cancelled
              </span>
            ) : (
              <span className="event-tag going">
                <CalendarCheck size={12} aria-hidden="true" /> Going
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
