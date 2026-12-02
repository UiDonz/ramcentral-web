import { useEffect, useRef, useState } from 'react';
import { Check, Users, Lock, Ban } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import useMyRsvps from '../hooks/useMyRsvps';
import {
  rsvpToEvent,
  cancelRsvp,
  spotsFor,
  rsvpPosition,
  listenToAttendees,
  isCancelled,
  eventTimeMs,
  VISIBILITY
} from '../services/events';

// The RSVP row on an event card: the RSVP / "✓ Going" button, the "12 going" count (click it
// to see who's going), spots left / waitlist, and the Members only / Cancelled tags.
// Used on club pages and the Events page.
export default function EventRsvp({ event, canRsvp = true }) {
  const { currentUser, profile } = useAuth();
  const myRsvps = useMyRsvps();
  const mine = myRsvps.get(event.id);
  const going = mine && mine.status === 'going';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [position, setPosition] = useState(null);
  const [showWho, setShowWho] = useState(false);
  const [who, setWho] = useState(null);
  const whoRef = useRef(null);

  const cancelled = isCancelled(event);
  const past = eventTimeMs(event.dateTime) < new Date().setHours(0, 0, 0, 0);
  const spots = spotsFor(event);
  const hasCap = !!event.capacity;
  const onWaitlist = going && hasCap && position && position > event.capacity;
  const full = hasCap && spots.left === 0;

  // Your place in line, only needed when the event has a limit.
  const rsvpAtMs = mine?.rsvpAt?.toMillis ? mine.rsvpAt.toMillis() : null;
  useEffect(() => {
    let active = true;
    if (!going || !hasCap || !mine?.rsvpAt) {
      setPosition(null);
      return undefined;
    }
    rsvpPosition(event.id, mine.rsvpAt)
      .then((p) => active && setPosition(p))
      .catch(() => active && setPosition(null));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id, going, hasCap, rsvpAtMs, event.attendeeCount]);

  // Who's going: loaded only while the list is open.
  useEffect(() => {
    if (!showWho) return undefined;
    return listenToAttendees(event.id, setWho, () => setWho([]));
  }, [showWho, event.id]);
  useEffect(() => {
    if (!showWho) return undefined;
    const close = (e) => {
      if (whoRef.current && !whoRef.current.contains(e.target)) setShowWho(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [showWho]);

  async function toggle() {
    if (!currentUser || busy) return;
    setBusy(true);
    setError('');
    try {
      if (going) await cancelRsvp(event, currentUser.uid);
      else await rsvpToEvent(event, { uid: currentUser.uid, name: profile?.name });
    } catch (err) {
      setError(err.code === 'permission-denied' ? 'Couldn’t save your RSVP. Try again in a moment.' : err.message);
    } finally {
      setBusy(false);
    }
  }

  const rsvpList = (who || []).filter((a) => a.status === 'going');
  const goingList = hasCap ? rsvpList.slice(0, event.capacity) : rsvpList;
  const waitList = hasCap ? rsvpList.slice(event.capacity) : [];
  const nameOf = (a) => (a.uid === currentUser?.uid ? 'You' : a.name || 'Member');
  const youFirst = (list) => [...list].sort((a, b) => (a.uid === currentUser?.uid ? -1 : b.uid === currentUser?.uid ? 1 : 0));

  return (
    <div className="event-rsvp">
      <div className="event-rsvp-tags">
        {event.visibility === VISIBILITY.MEMBERS && (
          <span className="event-tag">
            <Lock size={12} aria-hidden="true" /> Members only
          </span>
        )}
        {cancelled && (
          <span className="event-tag cancelled">
            <Ban size={12} aria-hidden="true" /> Cancelled
          </span>
        )}
      </div>

      {cancelled ? (
        going && <p className="event-rsvp-note">This event was cancelled. Your RSVP no longer applies.</p>
      ) : (
        <div className="event-rsvp-row">
          {!past && canRsvp && currentUser && (
            <button
              type="button"
              className={`event-rsvp-btn${going ? ' going' : ''}${onWaitlist ? ' waitlist' : ''}`}
              onClick={toggle}
              disabled={busy}
              aria-pressed={!!going}
              title={going ? 'Click to cancel your RSVP' : undefined}
            >
              {going ? (
                <>
                  <Check size={15} aria-hidden="true" />
                  {onWaitlist ? `Waitlist #${position - event.capacity}` : 'Going'}
                </>
              ) : full ? (
                'Join waitlist'
              ) : (
                'RSVP'
              )}
            </button>
          )}
          <span className="event-rsvp-count-wrap" ref={whoRef}>
            <button type="button" className="event-rsvp-count" onClick={() => setShowWho((v) => !v)} aria-expanded={showWho}>
              <Users size={14} aria-hidden="true" />
              {past && event.checkedInCount ? `${event.checkedInCount} attended · ` : ''}
              {spots.going} going
              {hasCap && !past && (spots.left > 0 ? ` · ${spots.left} spots left` : ` · Full`)}
              {spots.waitlist > 0 && ` · ${spots.waitlist} on waitlist`}
            </button>
            {showWho && (
              <div className="event-who" role="dialog" aria-label="Who's going">
                {who === null ? (
                  <p className="event-who-empty">Loading...</p>
                ) : goingList.length === 0 ? (
                  <p className="event-who-empty">No one yet - be the first!</p>
                ) : (
                  <>
                    <div className="event-who-head">Going ({goingList.length})</div>
                    <ul>
                      {youFirst(goingList).map((a) => (
                        <li key={a.uid}>
                          {nameOf(a)}
                          {a.checkedIn && <Check size={13} aria-label="checked in" className="event-who-check" />}
                        </li>
                      ))}
                    </ul>
                    {waitList.length > 0 && (
                      <>
                        <div className="event-who-head">Waitlist ({waitList.length})</div>
                        <ul>
                          {waitList.map((a, i) => (
                            <li key={a.uid}>
                              {i + 1}. {nameOf(a)}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </span>
        </div>
      )}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
