import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import {
  getClub,
  listenToMembers,
  getMembership,
  joinClub,
  leaveClub,
  approveMembership,
  changeMemberRole,
  certifyOfficer,
  revokeCertification,
  updateClub,
  archiveClub,
  unarchiveClub,
  approveClubApplication,
  denyClubApplication,
  listenToAnnouncements,
  postAnnouncement
} from '../services/clubs';

import {
 listenToClubEvents,
 listenToPastClubEvents,
 createEvent,
 updateEvent,
 cancelEvent
} from '../services/events';

import DateTimePicker from '../components/DateTimePicker';
import {
  isClubOfficerRole,
  canManageRoles,
  canAssignRole,
  canViewClubFinances,
  canManageClubFinances,
  canManageLogistics,
  isStaff,
  CLUB_ROLES,
  CLUB_ROLE_LABELS
} from '../services/rbac';
import {
  requestBudget,
  listenToClubBudgetRequests,
  logClubExpense,
  listenToClubExpenses,
  requestRoomBooking,
  listenToClubRoomBookings
} from '../services/admin';
import ClubChat from '../components/ClubChat';
import EventRsvp from '../components/EventRsvp';
import CheckInPanel from '../components/CheckInPanel';
import EventAccessFields from '../components/EventAccessFields';
import useMyRsvps from '../hooks/useMyRsvps';
import { isCancelled } from '../services/events';
import ClubPaperworkPanel from '../components/paperwork/ClubPaperworkPanel';
import PastEvents from '../components/PastEvents';
import EventFilters, { NO_EVENT_FILTER, matchesEventFilter, isFiltering } from '../components/EventFilters';
import { CARD_THEMES, cardThemeClass, cardThemeStyle } from '../data/cardThemes';
import CardThemeIcon from '../components/CardThemeIcon';
import EventBackgroundPicker from '../components/EventBackgroundPicker';
import ClubMoneyPanel from '../components/money/ClubMoneyPanel';
import ExpenseHistory from '../components/money/ExpenseHistory';
import FoldSection from '../components/FoldSection';
import { listenToClubSpend, clubActionNeeded } from '../services/clubMoney';
import { majorBreakdown, formatShare } from '../services/recommendations';
import { parseTags, SUGGESTED_TAGS } from '../utils/tags';
import { rankOf } from '../services/rbac';
// Turns a saved event time into the 'YYYY-MM-DDTHH:mm' text the date picker uses.
function toDateTimeValue(ts) {
  const d = new Date(ts && ts.seconds ? ts.seconds * 1000 : ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Member display names, kept for the whole visit so going back to a club doesn't re-read every user doc.
const nameCache = {};

export default function ClubDetail() {
  const { clubId } = useParams();
  const { currentUser, profile } = useAuth();
  const [club, setClub] = useState(null);
  const [members, setMembers] = useState([]);
  const [myMembership, setMyMembership] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [events, setEvents] = useState([]);
  const [pastEvents, setPastEvents] = useState([]);
  const [announcementForm, setAnnouncementForm] = useState({ title: '', body: '' });
  const EMPTY_EVENT = { title: '', description: '', location: '', dateTime: '', background: '', visibility: 'public', capacity: '' };
  const [eventForm, setEventForm] = useState(EMPTY_EVENT);
  const [checkinEventId, setCheckinEventId] = useState(null); // event whose check-in panel is open
  const [eventFilter, setEventFilter] = useState(NO_EVENT_FILTER); // Events tab search + date filter
  const [tab, setTab] = useState('overview');
  const [spend, setSpend] = useState([]);
  const [editingEvent, setEditingEvent] = useState(null); // { id, title, description, location, dateTime, background }
  const [editingInfo, setEditingInfo] = useState(false);
  const [infoForm, setInfoForm] = useState(null);
  const [memberNames, setMemberNames] = useState({});
  const [rbacError, setRbacError] = useState(null);
  const [confirmLeave, setConfirmLeave] = useState(false); // two-step Leave so nobody leaves by accident
  const [eventsLoadError, setEventsLoadError] = useState(null);
  const [eventMessage, setEventMessage] = useState(null); // { type: 'error' | 'ok', text }
  const [budgetRequests, setBudgetRequests] = useState([]);
  const [membersOpen, setMembersOpen] = useState(true); // Members has its own tab now, so it starts open
  const [expenses, setExpenses] = useState([]);
  const [budgetForm, setBudgetForm] = useState({ amount: '', reason: '' });
  const [expenseForm, setExpenseForm] = useState({ amount: '', description: '' });
  const [roomBookings, setRoomBookings] = useState([]);
  const [roomForm, setRoomForm] = useState({ room: '', dateTime: '', purpose: '' });

  useEffect(() => {
    getClub(clubId).then((c) => { setClub(c); setInfoForm(c); });
  }, [clubId]);

  // Live member count: the club doc is read once above, so keep just the
  // counters fresh without touching the edit form.
  useEffect(() => {
    return onSnapshot(doc(db, 'clubs', clubId), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      setClub((c) => (c ? { ...c, memberCount: d.memberCount, majorCounts: d.majorCounts, majorSampleSize: d.majorSampleSize } : c));
    });
  }, [clubId]);

  useEffect(() => {
    const unsub = listenToMembers(clubId, setMembers);
    return unsub;
  }, [clubId]);

  useEffect(() => {
    const unsub = listenToAnnouncements(clubId, setAnnouncements);
    return unsub;
  }, [clubId]);

  // Members-only events are only loaded for the club's approved members (and Staff);
  // everyone else asks for the public ones (firestore.rules allows nothing else).
  const seesAllEvents = myMembership?.status === 'approved' || isStaff(profile);
  const myRsvps = useMyRsvps();
  useEffect(() => {
    const unsub = listenToClubEvents(clubId, setEvents, (err) =>
      setEventsLoadError(`${err.code || 'error'}: ${err.message}`), seesAllEvents
    );
    return unsub;
 }, [clubId, seesAllEvents]);
 useEffect(() => {
 const unsub = listenToPastClubEvents(clubId, setPastEvents, undefined, seesAllEvents);
 return unsub;
 }, [clubId, seesAllEvents]);
 useEffect(() => {
 if (!currentUser) return;
 getMembership(clubId, currentUser.uid).then(setMyMembership);
  }, [clubId, currentUser, members]);

  // Resolves display names from the users collection (members only store uid + role); fine at club scale.
  useEffect(() => {
    const missing = members.filter((m) => !(m.uid in memberNames));
    if (missing.length === 0) return;
    missing.forEach(async (m) => {
      if (!(m.uid in nameCache)) {
        const snap = await getDoc(doc(db, 'users', m.uid));
        nameCache[m.uid] = snap.exists() ? snap.data().name : m.uid;
      }
      setMemberNames((prev) => ({ ...prev, [m.uid]: nameCache[m.uid] }));
    });
  }, [members]);

  // isClubOfficerRole is true for every non-member role, including the legacy generic 'officer'.
  const isOfficer = isClubOfficerRole(myMembership?.role);
  const isApprovedMember = myMembership?.status === 'approved';
  const isStaffUser = isStaff(profile);
  const pendingMembers = members.filter((m) => m.status === 'pending');

  // Club Finances panel: Treasurer, President and Co-President can view it (canViewClubFinances);
  // only the Treasurer can file requests or log expenses (canManageClubFinances).
  const canFinance = canViewClubFinances(myMembership?.role);
  const canFinanceManage = canManageClubFinances(myMembership?.role);

  // Room & Logistics panel: President, Co-President and Vice President only.
  const canLogistics = canManageLogistics(myMembership?.role);

  // The Finances tab is for the club's finance officers and Staff (Staff can only view).
  const showFinance = canFinance || isStaffUser;
  useEffect(() => {
    if (!showFinance) {
      setSpend([]);
      return undefined;
    }
    return listenToClubSpend(clubId, setSpend);
  }, [clubId, showFinance]);

  // Only subscribe when the user has access; firestore.rules would reject the read anyway.
  useEffect(() => {
    if (!canFinance) {
      setBudgetRequests([]);
      return undefined;
    }
    return listenToClubBudgetRequests(clubId, setBudgetRequests);
  }, [clubId, canFinance]);
  // The extra funds expense log: finance officers and Staff (Staff read it for the
  // Expense history; firestore.rules already allows that).
  useEffect(() => {
    if (!showFinance) {
      setExpenses([]);
      return undefined;
    }
    return listenToClubExpenses(clubId, setExpenses);
  }, [clubId, showFinance]);

  useEffect(() => {
    if (!canLogistics) {
      setRoomBookings([]);
      return;
    }
    const unsub = listenToClubRoomBookings(clubId, setRoomBookings);
    return unsub;
  }, [clubId, canLogistics]);

  async function runGuarded(fn, ...args) {
    setRbacError(null);
    try {
      await fn(...args);
    } catch (err) {
      setRbacError(err.message);
    }
  }

  // Leaving: a pending request cancels straight away; an approved member
  // confirms first, and the club's last President/Co-President can't leave
  // until someone else holds that role (or the club would have no leader).
  function lastLeader() {
    if (!myMembership || !['president', 'co_president'].includes(myMembership.role)) return false;
    return !members.some(
      (m) => m.uid !== currentUser.uid && m.status === 'approved' && ['president', 'co_president'].includes(m.role)
    );
  }
  function handleLeaveClick() {
    setRbacError(null);
    if (myMembership?.status === 'pending') return handleJoinLeave();
    if (lastLeader()) {
      setRbacError(
        `You're the club's only ${CLUB_ROLE_LABELS[myMembership.role]}. Make another member President on the Members tab first, or ask Staff.`
      );
      return undefined;
    }
    setConfirmLeave(true);
    return undefined;
  }

  async function handleJoinLeave() {
    setConfirmLeave(false);
    if (myMembership) {
      await leaveClub(clubId, currentUser.uid, myMembership.status === 'approved');
        setMyMembership(null);
      } else {
        await joinClub(clubId, currentUser.uid, club.requiresApproval, profile?.majors || []);
        setMyMembership(await getMembership(clubId, currentUser.uid));
      }
  }

  async function handlePostAnnouncement(e) {
    e.preventDefault();
    if (!announcementForm.title || !announcementForm.body) return;
    await postAnnouncement(clubId, currentUser.uid, announcementForm.title, announcementForm.body, {
      name: profile?.name,
      role: CLUB_ROLE_LABELS[myMembership?.role] || ''
    });
    setAnnouncementForm({ title: '', body: '' });
  }

  // Only the President, Co-President and Vice President can cancel an event.
  const canCancelEvents =
    myMembership?.status === 'approved' &&
    ['president', 'co_president', 'vice_president'].includes(myMembership?.role);

  async function handleCancelEvent(ev) {
    if (!window.confirm(`Cancel "${ev.title}"? People who RSVP'd will see it marked Cancelled; it disappears for everyone else.`)) return;
    try {
      await cancelEvent(ev.id);
      setEventMessage({ type: 'ok', text: 'Event cancelled.' });
    } catch (err) {
      setEventMessage({ type: 'error', text: `Couldn't cancel the event: ${err.message}` });
    }
  }

  async function handleCreateEvent(e) {
    e.preventDefault();
    if (!eventForm.title || !eventForm.dateTime) {
      setEventMessage({ type: 'error', text: 'Please enter an event title and a date and time.' });
      return;
    }
    try {
      await createEvent({ clubId, createdBy: currentUser.uid, ...eventForm });
      setEventForm(EMPTY_EVENT);
      setEventMessage({ type: 'ok', text: 'Event created.' });
    } catch (err) {
      setEventMessage({ type: 'error', text: `Couldn't create the event: ${err.message}` });
    }
  }

  function startEditEvent(ev) {
    setEventMessage(null);
    setEditingEvent({
      id: ev.id,
      title: ev.title || '',
      description: ev.description || '',
      location: ev.location || '',
      dateTime: toDateTimeValue(ev.dateTime),
      background: ev.background || '',
      visibility: ev.visibility || 'public',
      capacity: ev.capacity ? String(ev.capacity) : ''
    });
  }

  async function handleSaveEvent(e) {
    e.preventDefault();
    if (!editingEvent.title || !editingEvent.dateTime) {
      setEventMessage({ type: 'error', text: 'Please enter an event title and a date and time.' });
      return;
    }
    try {
      const { id, ...fields } = editingEvent;
      await updateEvent(id, fields);
      setEditingEvent(null);
      setEventMessage({ type: 'ok', text: 'Event updated.' });
    } catch (err) {
      setEventMessage({ type: 'error', text: `Couldn't update the event: ${err.message}` });
    }
  }

  function addSuggestedTag(tag) {
    setInfoForm((f) => ({ ...f, tagsText: parseTags([...parseTags(f.tagsText ?? f.tags), tag]).join(', ') }));
  }

  async function handleSaveInfo(e) {
    e.preventDefault();
    await updateClub(clubId, {
      tags: parseTags(infoForm.tagsText ?? infoForm.tags),
      description: infoForm.description,
 meetingTimes: infoForm.meetingTimes,
 contactInfo: infoForm.contactInfo,
 requiresApproval: infoForm.requiresApproval,
 cardTheme: infoForm.cardTheme || 'default'
 });
    setClub((c) => ({ ...c, ...infoForm, tags: parseTags(infoForm.tagsText ?? infoForm.tags) }));
    setEditingInfo(false);
  }
 function handleRoleChange(targetUid, newRole) {
 runGuarded(changeMemberRole, clubId, targetUid, newRole, myMembership, {
 uid: currentUser.uid,
 name: profile?.name,
 role: profile?.role
 });
 }
 async function handleRequestBudget(e) {
    e.preventDefault();
    if (!budgetForm.amount) return;
    await runGuarded(requestBudget, {
      clubId,
      clubName: club.name,
      amount: budgetForm.amount,
      reason: budgetForm.reason,
      requestedBy: currentUser.uid,
      actingMembership: myMembership
    });
    setBudgetForm({ amount: '', reason: '' });
  }

  async function handleLogExpense(e) {
    e.preventDefault();
    if (!expenseForm.amount) return;
    const actor = { uid: currentUser.uid, name: profile?.name, role: profile?.role };
    await runGuarded(logClubExpense, clubId, expenseForm, myMembership, actor);
    setExpenseForm({ amount: '', description: '' });
  }

  async function handleRequestRoom(e) {
    e.preventDefault();
    if (!roomForm.room) return;
    await runGuarded(requestRoomBooking, {
      clubId,
      clubName: club.name,
      room: roomForm.room,
      dateTime: roomForm.dateTime,
      purpose: roomForm.purpose,
      requestedBy: currentUser.uid,
      actingMembership: myMembership
    });
    setRoomForm({ room: '', dateTime: '', purpose: '' });
  }

  function handleCertifyToggle(member) {
    // The actor must include role: isStaff() checks actor.role === 'faculty'.
    const actor = { uid: currentUser.uid, name: profile?.name, role: profile?.role };
    runGuarded(member.certified ? revokeCertification : certifyOfficer, clubId, member.uid, actor);
  }

  if (!club) return <div className="page">Loading club...</div>;
  // Members and Chat are for the club's own members (Staff can see Members);
  // Finances and Paperwork are for officers and Staff.
  const canSeeMembers = isApprovedMember || isStaffUser;
  const showPaperwork = isOfficer || isStaffUser;
  const waitingCount = canFinance ? spend.filter(clubActionNeeded).length : 0;
  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'events', label: 'Events' },
    canSeeMembers && { id: 'members', label: 'Members', badge: isOfficer || isStaffUser ? pendingMembers.length : 0 },
    isApprovedMember && { id: 'chat', label: 'Chat' },
    showFinance && { id: 'finances', label: 'Finances', badge: waitingCount },
    showPaperwork && { id: 'paperwork', label: 'Paperwork' }
  ].filter(Boolean);
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'overview';
  const staffActor = { uid: currentUser?.uid, name: profile?.name, role: profile?.role };

  return (
    <div className="page">

      {/* Shown to everyone so officers know why the club isn't public yet; the action buttons are Staff-only. */}
      {club.status !== 'active' && (
        <div
          className="day-panel-empty"
          style={{ border: '1px solid #c99a3c', padding: '0.75rem', borderRadius: '6px', marginBottom: '1rem' }}
        >
          {club.status === 'pending' && 'This club is awaiting Staff approval and is not yet visible in the public directory.'}
          {club.status === 'archived' && 'This club has been archived and is hidden from the public directory.'}
          {isStaffUser && club.status === 'pending' && (
            <div className="form-actions" style={{ marginTop: '0.5em' }}>
              <button onClick={() => runGuarded(approveClubApplication, clubId, staffActor)}>Approve</button>
              <button className="secondary" onClick={() => runGuarded(denyClubApplication, clubId, staffActor)}>Deny</button>
            </div>
          )}
          {isStaffUser && club.status === 'archived' && (
            <div className="form-actions" style={{ marginTop: '0.5em' }}>
              <button onClick={() => runGuarded(unarchiveClub, clubId, staffActor)}>Restore</button>
            </div>
          )}
        </div>
      )}
      {rbacError && <p className="form-error">{rbacError}</p>}
      <div className="page-header">
        <div>
          <h1>{club.name}</h1>
          <p className="club-card-category">{club.category} &middot; {club.memberCount} members</p>
        </div>
        {(isApprovedMember || myMembership?.status === 'pending') && confirmLeave ? (
          <div className="leave-confirm" role="alert">
            <span>
              Leave {club.name}?
              {isOfficer ? ` You'll lose your ${CLUB_ROLE_LABELS[myMembership.role] || 'officer'} role.` : ''}
            </span>
            <button type="button" className="danger-button" onClick={handleJoinLeave}>
              Yes, leave
            </button>
            <button type="button" className="secondary" onClick={() => setConfirmLeave(false)}>
              Cancel
            </button>
          </div>
        ) : isApprovedMember || myMembership?.status === 'pending' ? (
          <button className="secondary" onClick={handleLeaveClick}>
            {myMembership.status === 'pending' ? 'Cancel request' : 'Leave club'}
          </button>
        ) : (
          <button onClick={handleJoinLeave}>{club.requiresApproval ? 'Request to join' : 'Join club'}</button>
        )}
      </div>

      <div className="tab-bar" role="tablist" aria-label="Club sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={`tab-btn${activeTab === t.id ? ' selected' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.badge > 0 && <span className="tab-badge" aria-label={`${t.badge} waiting`}>{t.badge}</span>}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (<>
      <section className="detail-section">
        <h2>About</h2>
        {!editingInfo ? (
          <>
            <p>{club.description}</p>
             {club.meetingTimes && <p><strong>Meets:</strong> {club.meetingTimes}</p>}
             {club.contactInfo && <p><strong>Contact:</strong> {club.contactInfo}</p>}
             {majorBreakdown(club, 3).length > 0 && (
                <p>
                  <strong>Most common majors:</strong>{' '}
                  {majorBreakdown(club, 3).map((m) => `${m.short} ${formatShare(m.share)}`).join(' · ')}
                </p>
             )}
             <div className="form-actions">
                {isOfficer && <button className="link-button" onClick={() => setEditingInfo(true)}>Edit club info</button>}
                {isStaffUser && club.status === 'active' && (
                <button className="link-button" onClick={() => runGuarded(archiveClub, clubId, staffActor)}>
                  Archive this club
                </button>
              )}
            </div>
          </>
        ) : (
          <form onSubmit={handleSaveInfo} className="inline-form">
            <label>Description
              <textarea value={infoForm.description} onChange={(e) => setInfoForm((f) => ({ ...f, description: e.target.value }))} />
            </label>
            <label>Meeting times
              <input value={infoForm.meetingTimes} onChange={(e) => setInfoForm((f) => ({ ...f, meetingTimes: e.target.value }))} />
            </label>
            <label>Contact info
              <input value={infoForm.contactInfo} onChange={(e) => setInfoForm((f) => ({ ...f, contactInfo: e.target.value }))} />
            </label>
            <label>Tags (separate with commas, up to 6)
              <input
                value={infoForm.tagsText ?? (infoForm.tags || []).join(', ')}
                placeholder="coding, networking, beginner-friendly"
                onChange={(e) => setInfoForm((f) => ({ ...f, tagsText: e.target.value }))}
              />
            </label>
            <div className="tag-suggestions">
              {SUGGESTED_TAGS.map((t) => (
                <button type="button" key={t} className="tag-suggest" onClick={() => addSuggestedTag(t)}>+ {t}</button>
              ))}
            </div>
            <label className="checkbox-label">
              <input type="checkbox" checked={infoForm.requiresApproval} onChange={(e) => setInfoForm((f) => ({ ...f, requiresApproval: e.target.checked }))} />
              Require officer approval to join
 </label>
 {(canManageRoles(myMembership) || isStaffUser) && (
 <div className="theme-picker">
 <strong>Club card style</strong>
 {['Colors', 'Images', 'Pictures'].map((group) => (
 <div
 key={group}
 className="theme-picker-group"
 role="radiogroup"
 aria-label={`${group} card backgrounds`}
 >
  {CARD_THEMES.filter((t) => t.group === group).map((t) => (
 <button
 key={t.id}
 type="button"
 role="radio"
 aria-checked={(infoForm.cardTheme || 'default') === t.id}
 title={t.label}
 className={`theme-swatch${cardThemeClass(t.id)}${
 (infoForm.cardTheme || 'default') === t.id ? ' selected' : ''
 }`}
 style={t.id === 'default' ? { background: 'var(--white)' } : cardThemeStyle(t.id)}
 onClick={() => setInfoForm((f) => ({ ...f, cardTheme: t.id }))}
 >
 <CardThemeIcon themeId={t.id} />
 <span className="theme-swatch-label">{t.label}</span>
 </button>
 ))}
 </div>
 ))}
 </div>
 )}
 <div className="form-actions">
 <button type="submit">Save</button>
              <button type="button" className="secondary" onClick={() => setEditingInfo(false)}>Cancel</button>
            </div>
          </form>
        )}
      </section>

      <section className="detail-section">
        <h2>Announcements</h2>
        {isOfficer && (
          <form onSubmit={handlePostAnnouncement} className="inline-form">
            <input
              placeholder="Announcement title"
              value={announcementForm.title}
              onChange={(e) => setAnnouncementForm((f) => ({ ...f, title: e.target.value }))}
            />
            <textarea
              placeholder="What's happening with the club?"
              value={announcementForm.body}
              onChange={(e) => setAnnouncementForm((f) => ({ ...f, body: e.target.value }))}
            />
            <button type="submit">Post announcement</button>
          </form>
        )}
        {announcements.length === 0 && <p className="empty-state">No announcements yet.</p>}
        {announcements.map((a) => (
          <div key={a.id} className="announcement">
            <h3>{a.title}</h3>
            <p>{a.body}</p>
          </div>
        ))}
        </section>
        </>)}

        {activeTab === 'events' && (<>
        <section className="detail-section">
        <h2>Events</h2>
        {isOfficer && (
          // Collapsed by default so the events list isn't pushed down by the form.
          <details className="collapsible-form">
          <summary>Create an event</summary>
          <form onSubmit={handleCreateEvent} className="inline-form">
            <input
              placeholder="Event title"
              value={eventForm.title}
              onChange={(e) => setEventForm((f) => ({ ...f, title: e.target.value }))}
            />
            <DateTimePicker
              value={eventForm.dateTime}
              onChange={(value) => setEventForm((f) => ({ ...f, dateTime: value }))}
            />
            <input
              placeholder="Location"
              value={eventForm.location}
              onChange={(e) => setEventForm((f) => ({ ...f, location: e.target.value }))}
            />
            <textarea
              placeholder="Description"
              value={eventForm.description}
              onChange={(e) => setEventForm((f) => ({ ...f, description: e.target.value }))}
            />
            <EventBackgroundPicker
              value={eventForm.background}
              title={eventForm.title}
              dateTime={eventForm.dateTime}
              location={eventForm.location}
              onChange={(background) => setEventForm((f) => ({ ...f, background }))}
            />
            <EventAccessFields value={eventForm} onChange={(patch) => setEventForm((f) => ({ ...f, ...patch }))} />
            <button type="submit">Create event</button>
            {eventMessage && (
              <p className={eventMessage.type === 'error' ? 'form-error' : 'form-success'}>
                {eventMessage.text}
              </p>
            )}
          </form>
          </details>
        )}
        {eventsLoadError && (
          <p className="form-error">Couldn't load this club's events ({eventsLoadError})</p>
        )}
        {!eventsLoadError && events.length > 0 && <EventFilters value={eventFilter} onChange={setEventFilter} />}
        {!eventsLoadError && events.length === 0 && <p className="empty-state">No upcoming events.</p>}
        {!eventsLoadError && events.length > 0 && isFiltering(eventFilter) &&
          !events.some((ev) => matchesEventFilter(ev, eventFilter)) && (
            <p className="empty-state">No upcoming events match. Try a different search or date.</p>
          )}
        {events
          .filter((ev) => !isCancelled(ev) || isOfficer || myRsvps.has(ev.id))
          .filter((ev) => matchesEventFilter(ev, eventFilter))
          .map((ev) =>
          editingEvent && editingEvent.id === ev.id ? (
            <form key={ev.id} onSubmit={handleSaveEvent} className="inline-form">
              <input
                placeholder="Event title"
                value={editingEvent.title}
                onChange={(e) => setEditingEvent((f) => ({ ...f, title: e.target.value }))}
              />
              <DateTimePicker
                value={editingEvent.dateTime}
                onChange={(value) => setEditingEvent((f) => ({ ...f, dateTime: value }))}
              />
              <input
                placeholder="Location"
                value={editingEvent.location}
                onChange={(e) => setEditingEvent((f) => ({ ...f, location: e.target.value }))}
              />
              <textarea
                placeholder="Description"
                value={editingEvent.description}
                onChange={(e) => setEditingEvent((f) => ({ ...f, description: e.target.value }))}
              />
              <EventBackgroundPicker
                value={editingEvent.background}
                title={editingEvent.title}
                dateTime={editingEvent.dateTime}
                location={editingEvent.location}
                onChange={(background) => setEditingEvent((f) => ({ ...f, background }))}
              />
              <EventAccessFields value={editingEvent} onChange={(patch) => setEditingEvent((f) => ({ ...f, ...patch }))} />
              <div className="form-actions">
                <button type="submit">Save changes</button>
                <button type="button" className="secondary" onClick={() => setEditingEvent(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
          <div key={ev.id} className={`event-card${cardThemeClass(ev.background)}${isCancelled(ev) ? ' is-cancelled' : ''}`} style={cardThemeStyle(ev.background)}>
            <CardThemeIcon themeId={ev.background} />
            <h3>{ev.title}</h3>
            <p>{new Date(ev.dateTime.seconds ? ev.dateTime.seconds * 1000 : ev.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
            {ev.location && <p>{ev.location}</p>}
            {ev.description && <p className="event-card-desc">{ev.description}</p>}
            <EventRsvp event={ev} />
            {!isCancelled(ev) && (isOfficer || canCancelEvents) && (
              <div className="event-officer-actions">
                {isOfficer && (
                  <button className="secondary" onClick={() => setCheckinEventId(checkinEventId === ev.id ? null : ev.id)}>
                    Check-in
                  </button>
                )}
                {isOfficer && (
                  <button className="secondary" onClick={() => startEditEvent(ev)}>
                    Edit
                  </button>
                )}
                {canCancelEvents && (
                  <button className="secondary" onClick={() => handleCancelEvent(ev)}>
                    Cancel event
                  </button>
                )}
              </div>
            )}
            {isOfficer && checkinEventId === ev.id && <CheckInPanel event={ev} onClose={() => setCheckinEventId(null)} />}
          </div>
          ))}
  </section>
  <section className="detail-section">
  <PastEvents events={pastEvents.filter((ev) => matchesEventFilter(ev, eventFilter, { upcoming: false }))} isOfficer={isOfficer} />
  </section>
  </>)}

  {activeTab === 'members' && canSeeMembers && (<>
  <section className="detail-section">
        <h2>Members ({members.filter((m) => m.status === 'approved').length})</h2>
 <button
   type="button"
   className="members-toggle"
   aria-expanded={membersOpen}
   aria-label={membersOpen ? 'Hide members' : 'Show members'}
   onClick={() => setMembersOpen((o) => !o)}
 >
   <span aria-hidden="true">{membersOpen ? '▴' : '▾'}</span>
 </button>
 {(isOfficer || isStaffUser) && pendingMembers.length > 0 && (
 <div>
 <h3>Pending requests</h3>
 {pendingMembers.map((m) => (
              <div key={m.uid} className="member-row">
                <span>{memberNames[m.uid] || m.uid}</span>
                <button onClick={() => approveMembership(clubId, m.uid)}>Approve</button>
              </div>
            ))}
          </div>
        )}
        {/* Pending requests above stay visible even when the list is collapsed. */}
        {membersOpen && (<>
        {/* Officers first, highest role at the top; then everyone else A-Z. */}
        {members
          .filter((m) => m.status === 'approved')
          .sort(
            (a, b) =>
              rankOf(a.role) - rankOf(b.role) ||
              String(memberNames[a.uid] || '').localeCompare(String(memberNames[b.uid] || ''))
          )
          .map((m) => (
          <div key={m.uid} className="member-row">
            <span>{m.uid === currentUser.uid ? `${profile?.name} (you)` : (memberNames[m.uid] || m.uid)}</span>
            <span className={`badge role-badge role-${m.role || 'member'}`}>{CLUB_ROLE_LABELS[m.role] || m.role}</span>
            {m.certified && (
              <span className="certified-badge" title="Certified student leader">&#10003; Certified</span>
            )}
            {/* Only a President/Co-President (or Staff) gets the role dropdown, never on their own row. */}
 {(canManageRoles(myMembership) || isStaffUser) && m.uid !== currentUser.uid && (
 <select
 className="role-select"
 value={m.role}
 aria-label={`Change ${memberNames[m.uid] || 'member'}'s role`}
 onChange={(e) => handleRoleChange(m.uid, e.target.value)}
 >
 {CLUB_ROLES.filter((r) => r === m.role || isStaffUser || canAssignRole(myMembership, r)).map((r) => (
                  <option key={r} value={r}>{CLUB_ROLE_LABELS[r]}</option>
                ))}
              </select>
            )}
            {isStaffUser && isClubOfficerRole(m.role) && (
              <button className="link-button" onClick={() => handleCertifyToggle(m)}>
                {m.certified ? 'Revoke certification' : 'Certify'}
               </button>
             )}
           </div>
         ))}
       </>)}
       </section>
       </>)}

       {/* Official paperwork, officer trainings, re-registration and trips. Only this club's officers and Staff
           see it, and firestore.rules block the reads for everyone else. */}
       {activeTab === 'paperwork' && showPaperwork && (
         <ClubPaperworkPanel
           clubId={clubId}
           club={club}
           members={members}
           memberNames={memberNames}
           myMembership={myMembership}
           currentUser={currentUser}
           profile={profile}
           isStaffUser={isStaffUser}
           isOfficer={isOfficer}
           actor={{ uid: currentUser.uid, name: profile?.name, email: profile?.email, role: profile?.role }}
         />
       )}

      {/* Club Finances: only the Treasurer, President and Co-President see it; other roles' reads are also rejected in firestore.rules. */}

      {activeTab === 'finances' && showFinance && (
        <ClubMoneyPanel
          club={club}
          clubId={clubId}
          spend={spend}
          myMembership={myMembership}
          actor={{ uid: currentUser.uid, name: profile?.name, role: profile?.role }}
          isStaffUser={isStaffUser}
        />
      )}

      {activeTab === 'finances' && canFinance && (
        <FoldSection id="fin-extra" title="Extra funds & expense log">
          <div className="stat-tile-row">
            <div className="stat-tile">
              <div className="stat-tile-value">${(club.budgetReceived || 0).toLocaleString()}</div>
              <div className="stat-tile-label">Received</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-value">${(club.budgetSpent || 0).toLocaleString()}</div>
              <div className="stat-tile-label">Spent</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-value">
                ${((club.budgetReceived || 0) - (club.budgetSpent || 0)).toLocaleString()}
              </div>
              <div className="stat-tile-label">Remaining</div>
            </div>
          </div>
          <h3>Request funds from Staff</h3>
          {/* Only the Treasurer sees the request form; the President/Co-President get the panel for oversight. */}
          {canFinanceManage ? (
            <form onSubmit={handleRequestBudget} className="inline-form">
              <label>Amount ($)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={budgetForm.amount}
                  onChange={(e) => setBudgetForm((f) => ({ ...f, amount: e.target.value }))}
                  required
                />
              </label>
              <label>Reason
                <input
                  placeholder="e.g. Spring showcase supplies"
                  value={budgetForm.reason}
                  onChange={(e) => setBudgetForm((f) => ({ ...f, reason: e.target.value }))}
                />
              </label>
              <button type="submit">Submit request</button>
            </form>
          ) : (
            <p className="empty-state">Only this club's Treasurer can file a new request.</p>
          )}
          {budgetRequests.length === 0 && <p className="empty-state">No budget requests filed yet.</p>}
          {budgetRequests.map((r) => (
            <div key={r.id} className="member-row">
              <span>${r.amount}{r.reason ? ` – ${r.reason}` : ''}</span>
              <span className={`status-pill status-${r.status === 'pending' ? 'pending' : r.status === 'approved' ? 'active' : 'archived'}`}>
                {r.status}
              </span>
            </div>
          ))}
          <h3>Log an expense</h3>
          {canFinanceManage ? (
            <form onSubmit={handleLogExpense} className="inline-form">
              <label>Amount ($)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={expenseForm.amount}
                  onChange={(e) => setExpenseForm((f) => ({ ...f, amount: e.target.value }))}
                  required
                />
              </label>
              <label>Description
                <input
                  placeholder="e.g. Poster printing"
                  value={expenseForm.description}
                  onChange={(e) => setExpenseForm((f) => ({ ...f, description: e.target.value }))}
                />
              </label>
              <button type="submit">Log expense</button>
            </form>
          ) : (
            <p className="empty-state">Only this club's Treasurer can log an expense.</p>
          )}
          {expenses.length === 0 && <p className="empty-state">No expenses logged yet.</p>}
          {expenses.map((ex) => (
            <div key={ex.id} className="member-row">
              <span>${ex.amount}{ex.description ? ` – ${ex.description}` : ''}</span>
              <span className="badge">{ex.loggedByName}</span>
            </div>
          ))}
        </FoldSection>
      )}

      {activeTab === 'finances' && showFinance && (
        <ExpenseHistory club={club} spend={spend} expenses={expenses} />
      )}

      {/* Room & Logistics: President, Co-President and Vice President only. */}

      {activeTab === 'paperwork' && canLogistics && (
        <section className="detail-section">
          <h2>Room &amp; Logistics</h2>
          <form onSubmit={handleRequestRoom} className="inline-form">
            <label>Room
              <input
                placeholder="e.g. Student Center 204"
                value={roomForm.room}
                onChange={(e) => setRoomForm((f) => ({ ...f, room: e.target.value }))}
                required
              />
            </label>
            <div className="dtp-field-group">
              <span>Date &amp; time</span>
              <DateTimePicker
                value={roomForm.dateTime}
                onChange={(value) => setRoomForm((f) => ({ ...f, dateTime: value }))}
              />
            </div>
            <label>Purpose
              <input
                placeholder="e.g. General meeting"
                value={roomForm.purpose}
                onChange={(e) => setRoomForm((f) => ({ ...f, purpose: e.target.value }))}
              />
            </label>
            <button type="submit">Request room</button>
          </form>
          {roomBookings.length === 0 && <p className="empty-state">No room requests filed yet.</p>}
          {roomBookings.map((r) => (
            <div key={r.id} className="member-row">
              <span>{r.room}{r.purpose ? ` – ${r.purpose}` : ''}</span>
              <span className={`status-pill status-${r.status === 'pending' ? 'pending' : r.status === 'approved' ? 'active' : 'archived'}`}>
                {r.status}
              </span>
            </div>
          ))}
        </section>
      )}


{activeTab === 'chat' && isApprovedMember && (
  <section className="detail-section">
    <h2>Club Chat</h2>

    <ClubChat
      clubId={clubId}
      clubName={club.name}
      uid={currentUser.uid}
      name={profile?.name}
      isOfficer={isOfficer}
    />
  </section>
)}
</div>

  );
}
