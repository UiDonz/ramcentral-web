import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { checkInToEvent } from '../services/events';

// Where an event's QR code leads (/checkin/<eventId>?c=<code>). Checks the signed-in person
// in once and shows the result. The page is behind the login, so someone who isn't signed
// in logs in first.
export default function CheckIn() {
  const { eventId } = useParams();
  const [params] = useSearchParams();
  const code = params.get('c') || '';
  const { currentUser, profile } = useAuth();
  const [state, setState] = useState({ status: 'working' });
  const started = useRef(false);

  useEffect(() => {
    if (!currentUser || started.current) return;
    started.current = true;
    if (!code) {
      setState({ status: 'error', message: 'This link is missing its check-in code. Scan the QR code again.' });
      return;
    }
    checkInToEvent(eventId, code, { uid: currentUser.uid, name: profile?.name })
      .then((res) => setState({ status: res.status, event: res.event }))
      .catch((err) => setState({ status: 'error', message: err.message }));
  }, [currentUser, profile, eventId, code]);

  const ok = state.status === 'checked-in' || state.status === 'already';
  return (
    <div className="page">
      <div className="checkin-result">
        {state.status === 'working' ? (
          <p className="pw-sub">Checking you in...</p>
        ) : ok ? (
          <>
            <CheckCircle2 size={52} aria-hidden="true" className="checkin-result-icon ok" />
            <h1>{state.status === 'already' ? 'You’re already checked in' : 'You’re checked in!'}</h1>
            <p>{state.event?.title}</p>
            {state.event?.clubId && <Link to={`/clubs/${state.event.clubId}`}>Go to the club page</Link>}
          </>
        ) : (
          <>
            <AlertCircle size={52} aria-hidden="true" className="checkin-result-icon bad" />
            <h1>Couldn’t check you in</h1>
            <p>{state.message}</p>
            <Link to="/events">See upcoming events</Link>
          </>
        )}
      </div>
    </div>
  );
}
