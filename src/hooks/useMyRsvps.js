import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { subscribeMyRsvps } from '../services/events';

// Your RSVPs as a Map (eventId -> attendee record), kept live by ONE shared listener
// no matter how many event cards are on screen.
export default function useMyRsvps() {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || null;
  const [rsvps, setRsvps] = useState(() => new Map());
  useEffect(() => subscribeMyRsvps(uid, (m) => setRsvps(new Map(m))), [uid]);
  return rsvps;
}
