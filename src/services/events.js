import {
  collection,
  collectionGroup,
  doc,
  addDoc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  onSnapshot,
  increment,
  writeBatch,
  getCountFromServer
} from 'firebase/firestore';
import { db } from '../firebase';
import { CARD_THEMES } from '../data/cardThemes';

const eventsCol = collection(db, 'events');
const attendeesCol = (eventId) => collection(db, 'events', eventId, 'attendees');
const attendeeDoc = (eventId, uid) => doc(db, 'events', eventId, 'attendees', uid);
const checkinDoc = (eventId) => doc(db, 'events', eventId, 'private', 'checkin');

// --- Who can see an event --------------------------------------------------------------
// visibility: 'public' (anyone signed in) or 'members' (only the club's approved members
// and Staff - enforced in firestore.rules). Lists that cover many clubs ask for the public
// events plus, separately, the members-only events of the clubs you're in, because
// Firestore rules only allow queries that can't return events you aren't allowed to read.
export const VISIBILITY = { PUBLIC: 'public', MEMBERS: 'members' };

// Only a real card theme id is saved; anything else (or the plain card) is saved as ''.
function cleanBackground(id) {
  return id && id !== 'default' && CARD_THEMES.some((t) => t.id === id) ? id : '';
}
function cleanCapacity(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 5000) : null;
}

// Midnight at the start of today. Listing events from here (not from this exact
// moment) keeps an event made for "now" or earlier today from vanishing at once.
function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

const toMs = (t) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : new Date(t).getTime());
const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

// Runs several event queries as one listener: results are merged, de-duplicated and sorted.
function listenMerged(queries, callback, onError, desc = false) {
  const parts = queries.map(() => null);
  const emit = () => {
    if (parts.some((p) => p === null)) return;
    const byId = new Map();
    parts.flat().forEach((e) => byId.set(e.id, e));
    const list = [...byId.values()].sort((a, b) => (desc ? toMs(b.dateTime) - toMs(a.dateTime) : toMs(a.dateTime) - toMs(b.dateTime)));
    callback(list);
  };
  const unsubs = queries.map((q, i) =>
    onSnapshot(
      q,
      (snap) => {
        parts[i] = rows(snap);
        emit();
      },
      (err) => {
        console.error('[events] listener failed:', err);
        parts[i] = [];
        emit();
        if (onError) onError(err);
      }
    )
  );
  return () => unsubs.forEach((u) => u());
}

// viewer = { memberClubIds?: string[], isStaff?: boolean }. Staff see everything; everyone
// else sees public events plus the members-only events of clubs they belong to.
function rangeQueries(constraints, viewer = {}) {
  if (viewer.isStaff) return [query(eventsCol, ...constraints)];
  const qs = [query(eventsCol, where('visibility', '==', VISIBILITY.PUBLIC), ...constraints)];
  for (const clubId of (viewer.memberClubIds || []).slice(0, 30)) {
    qs.push(query(eventsCol, where('clubId', '==', clubId), where('visibility', '==', VISIBILITY.MEMBERS), ...constraints));
  }
  return qs;
}

export function listenToUpcomingEvents(callback, viewer, onError) {
  return listenMerged(rangeQueries([where('dateTime', '>=', startOfToday()), orderBy('dateTime', 'asc')], viewer), callback, onError);
}

// Every event whose date falls inside [start, end) - the Club Calendar, one month at a time,
// and the Command Center's semester count (Staff).
export function listenToEventsInRange(start, end, callback, onError, viewer) {
  return listenMerged(
    rangeQueries([where('dateTime', '>=', start), where('dateTime', '<', end), orderBy('dateTime', 'asc')], viewer),
    callback,
    onError
  );
}

// One club's upcoming events. canSeeAll = an approved member of this club, or Staff.
export function listenToClubEvents(clubId, callback, onError, canSeeAll = false) {
  const base = [where('clubId', '==', clubId)];
  if (!canSeeAll) base.push(where('visibility', '==', VISIBILITY.PUBLIC));
  const q = query(eventsCol, ...base, where('dateTime', '>=', startOfToday()), orderBy('dateTime', 'asc'));
  return listenMerged([q], callback, onError);
}

// Events that already happened, newest first - the "Past events" section on a club page.
// Capped at 100 so a club with years of history doesn't pull everything on every visit.
export function listenToPastClubEvents(clubId, callback, onError, canSeeAll = false) {
  const base = [where('clubId', '==', clubId)];
  if (!canSeeAll) base.push(where('visibility', '==', VISIBILITY.PUBLIC));
  const q = query(eventsCol, ...base, where('dateTime', '<', startOfToday()), orderBy('dateTime', 'desc'), limit(100));
  return listenMerged([q], callback, onError, true);
}

export async function createEvent({ clubId, title, description, location, dateTime, background, visibility, capacity, createdBy }) {
  await addDoc(eventsCol, {
    clubId,
    title,
    description: description || '',
    location: location || '',
    background: cleanBackground(background),
    dateTime: new Date(dateTime),
    visibility: visibility === VISIBILITY.MEMBERS ? VISIBILITY.MEMBERS : VISIBILITY.PUBLIC,
    capacity: cleanCapacity(capacity),
    status: 'published',
    attendeeCount: 0,
    checkedInCount: 0,
    createdBy,
    createdAt: serverTimestamp()
  });
}

// Edits an existing event; only the fields the edit form shows can change.
export async function updateEvent(eventId, { title, description, location, dateTime, background, visibility, capacity }) {
  await updateDoc(doc(db, 'events', eventId), {
    title,
    description: description || '',
    location: location || '',
    background: cleanBackground(background),
    dateTime: new Date(dateTime),
    visibility: visibility === VISIBILITY.MEMBERS ? VISIBILITY.MEMBERS : VISIBILITY.PUBLIC,
    capacity: cleanCapacity(capacity)
  });
}

// Cancelling marks the event cancelled instead of deleting it, so people who RSVP'd still
// see it with a "Cancelled" note. Everyone else stops seeing it.
// The UI only offers this to a club's President, Co-President or Vice President.
export async function cancelEvent(eventId) {
  await updateDoc(doc(db, 'events', eventId), { status: 'cancelled', cancelledAt: serverTimestamp() });
}

export const isCancelled = (ev) => ev?.status === 'cancelled';

// --- RSVPs ------------------------------------------------------------------------------
// events/{id}/attendees/{uid} = { uid, eventId, name, status: 'going' | 'walkin', rsvpAt,
// checkedIn, checkedInAt }. The event's attendeeCount counts 'going' RSVPs and changes in the
// same batch as the RSVP itself (firestore.rules checks that). With a capacity, the first
// `capacity` RSVPs by time are going and the rest are the waitlist, so when someone cancels,
// the next person moves up automatically - nothing has to be rewritten.

export async function rsvpToEvent(event, { uid, name }) {
  const batch = writeBatch(db);
  batch.set(attendeeDoc(event.id, uid), {
    uid,
    eventId: event.id,
    clubId: event.clubId,
    name: name || 'Member',
    status: 'going',
    rsvpAt: serverTimestamp(),
    checkedIn: false
  });
  batch.update(doc(db, 'events', event.id), { attendeeCount: increment(1) });
  await batch.commit();
}

export async function cancelRsvp(event, uid) {
  const batch = writeBatch(db);
  batch.delete(attendeeDoc(event.id, uid));
  batch.update(doc(db, 'events', event.id), { attendeeCount: increment(-1) });
  await batch.commit();
}

// Spots shown on a card: { going, waitlist, left } (left is null when there's no limit).
export function spotsFor(event) {
  const count = Math.max(0, event.attendeeCount || 0);
  const cap = event.capacity || null;
  if (!cap) return { going: count, waitlist: 0, left: null };
  return { going: Math.min(count, cap), waitlist: Math.max(0, count - cap), left: Math.max(0, cap - count) };
}

// Your place in line for an event with a capacity: 1-based, among everyone who RSVP'd.
export async function rsvpPosition(eventId, rsvpAt) {
  if (!rsvpAt) return null;
  const snap = await getCountFromServer(query(attendeesCol(eventId), where('rsvpAt', '<', rsvpAt)));
  return snap.data().count + 1;
}

// Everyone on an event's list (RSVPs and walk-ins), oldest RSVP first.
export function listenToAttendees(eventId, callback, onError) {
  return onSnapshot(
    attendeesCol(eventId),
    (snap) => {
      const list = rows(snap).sort((a, b) => (toMs(a.rsvpAt) || Infinity) - (toMs(b.rsvpAt) || Infinity));
      callback(list);
    },
    (err) => {
      console.error('[events] listenToAttendees failed:', err);
      if (onError) onError(err);
    }
  );
}

// --- Your RSVPs (one shared listener for the whole app) ----------------------------------
let myUid = null;
let myUnsub = null;
let myRsvps = new Map(); // eventId -> attendee record
const mySubscribers = new Set();
export function subscribeMyRsvps(uid, cb) {
  if (uid !== myUid) {
    if (myUnsub) myUnsub();
    myUid = uid;
    myRsvps = new Map();
    myUnsub = uid
      ? onSnapshot(
          query(collectionGroup(db, 'attendees'), where('uid', '==', uid)),
          (snap) => {
            myRsvps = new Map(snap.docs.map((d) => [d.data().eventId || d.ref.parent.parent.id, { id: d.id, ...d.data() }]));
            mySubscribers.forEach((f) => f(myRsvps));
          },
          (err) => console.error('[events] my RSVPs listener failed:', err)
        )
      : null;
  }
  mySubscribers.add(cb);
  cb(myRsvps);
  return () => mySubscribers.delete(cb);
}

// The events behind your RSVPs (each read once per session).
const eventCache = new Map();
export async function getEventsByIds(ids) {
  const out = [];
  await Promise.all(
    ids.map(async (id) => {
      if (!eventCache.has(id)) {
        try {
          const snap = await getDoc(doc(db, 'events', id));
          eventCache.set(id, snap.exists() ? { id, ...snap.data() } : null);
        } catch {
          eventCache.set(id, null);
        }
      }
      if (eventCache.get(id)) out.push(eventCache.get(id));
    })
  );
  return out;
}
export function forgetCachedEvent(id) {
  eventCache.delete(id);
}

// --- Check-in ---------------------------------------------------------------------------
// Officers open check-in for an event, which writes a secret code to
// events/{id}/private/checkin (only officers can read it). The QR code links to
// /checkin/<eventId>?c=<code>; scanning it checks the signed-in person in. Check-in works
// from 30 minutes before the start time until 6 hours after, unless an officer closes it,
// and "New code" makes old screenshots of the QR stop working.
export const CHECKIN_OPENS_BEFORE_MIN = 30;
export const CHECKIN_CLOSES_AFTER_H = 6;

const newCode = () => {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
};

export function checkinWindow(event) {
  const start = toMs(event.dateTime);
  return { opens: start - CHECKIN_OPENS_BEFORE_MIN * 60e3, closes: start + CHECKIN_CLOSES_AFTER_H * 3600e3 };
}

export function listenToCheckin(eventId, callback) {
  return onSnapshot(
    checkinDoc(eventId),
    (snap) => callback(snap.exists() ? snap.data() : null),
    () => callback(null)
  );
}
export async function openCheckin(eventId) {
  await setDoc(checkinDoc(eventId), { code: newCode(), closed: false, updatedAt: serverTimestamp() });
}
export async function closeCheckin(eventId) {
  await setDoc(checkinDoc(eventId), { closed: true, updatedAt: serverTimestamp() }, { merge: true });
}
export const checkinUrl = (eventId, code) => `${window.location.origin}/checkin/${eventId}?c=${encodeURIComponent(code)}`;

// Checks the signed-in person in. Returns 'checked-in' or 'already'. Errors carry a short,
// readable message (wrong/old code, not open yet, members only...).
export async function checkInToEvent(eventId, code, { uid, name }) {
  const evSnap = await getDoc(doc(db, 'events', eventId));
  if (!evSnap.exists()) throw new Error('This event no longer exists.');
  const event = { id: eventId, ...evSnap.data() };
  if (isCancelled(event)) throw new Error('This event was cancelled.');
  const { opens, closes } = checkinWindow(event);
  if (Date.now() < opens) throw new Error(`Check-in opens ${CHECKIN_OPENS_BEFORE_MIN} minutes before the event starts.`);
  if (Date.now() > closes) throw new Error('Check-in for this event has closed.');
  const mine = await getDoc(attendeeDoc(eventId, uid));
  if (mine.exists() && mine.data().checkedIn) return { status: 'already', event };
  const batch = writeBatch(db);
  if (mine.exists()) {
    batch.update(attendeeDoc(eventId, uid), { checkedIn: true, checkedInAt: serverTimestamp(), code });
  } else {
    // Walk-in: checked in without an RSVP.
    batch.set(attendeeDoc(eventId, uid), {
      uid,
      eventId,
      clubId: event.clubId,
      name: name || 'Member',
      status: 'walkin',
      checkedIn: true,
      checkedInAt: serverTimestamp(),
      code
    });
  }
  batch.update(doc(db, 'events', eventId), { checkedInCount: increment(1) });
  try {
    await batch.commit();
  } catch (err) {
    if (err.code === 'permission-denied') {
      throw new Error('That check-in code didn’t work. It may be old or check-in may be closed - ask an officer to show the current QR code.');
    }
    throw err;
  }
  return { status: 'checked-in', event };
}

// Spreadsheet (CSV) of an event's attendance, for club records or Student Activities.
export function attendanceCsv(event, attendees) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const when = (t) => (t ? new Date(toMs(t)).toLocaleString() : '');
  const lines = [['Name', 'RSVP', 'Checked in', 'Checked in at', 'RSVP time'].map(esc).join(',')];
  for (const a of attendees) {
    lines.push(
      [a.name, a.status === 'walkin' ? 'Walk-in (no RSVP)' : 'Yes', a.checkedIn ? 'Yes' : 'No', when(a.checkedInAt), when(a.rsvpAt)].map(esc).join(',')
    );
  }
  return `${event.title} - ${new Date(toMs(event.dateTime)).toLocaleString()}\n` + lines.join('\n');
}

export { toMs as eventTimeMs };
