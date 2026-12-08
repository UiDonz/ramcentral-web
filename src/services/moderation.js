// Staff moderation for club chat (Command Center > Reports).
//
// What Staff can do about a reported message, lightest first:
//   - Remove the message: it stays in Firestore (so the record survives) but the chat shows
//     "Message removed by Staff" instead of the text.  -> clubs/{clubId}/messages/{id}.removed
//   - Warn the person: they get a notice they have to acknowledge.
//   - Mute them in this club or in every club chat for 24 hours, 7 days or 30 days. Muted
//     people can still read but can't send, react or post polls until it runs out on its own.
// Every action needs a reason, is logged to the Audit Trail, and creates a notice for the
// person (moderation/{id}) explaining what happened and why. Active mutes live in
// chatMutes/{uid} so firestore.rules can check them on every message write.
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  writeBatch
} from 'firebase/firestore';
import { db } from '../firebase';
import { assertPermission, isStaff } from './rbac';
import { logAudit } from './admin';

export const MUTE_LENGTHS = [
  { id: '24h', label: '24 hours', ms: 24 * 60 * 60 * 1000 },
  { id: '7d', label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
  { id: '30d', label: '30 days', ms: 30 * 24 * 60 * 60 * 1000 }
];

export const ACTION_LABELS = {
  removed: 'Message removed',
  warning: 'Warning',
  mute: 'Muted'
};

const msOf = (ts) => (ts?.toMillis ? ts.toMillis() : ts?.seconds != null ? ts.seconds * 1000 : 0);

// ---------- Context: the conversation around a reported message ----------

// The reported message plus up to `before` messages before it and `after` after it, read
// live from the club chat (chat messages are never deleted, only marked removed).
export async function getMessageContext(clubId, messageId, { before = 5, after = 5 } = {}) {
  const col = collection(db, 'clubs', clubId, 'messages');
  const snap = await getDoc(doc(col, messageId));
  if (!snap.exists()) return { messages: [], missing: true };
  const target = { id: snap.id, ...snap.data() };
  const at = target.createdAt;
  if (!at) return { messages: [target] };
  const [b, a] = await Promise.all([
    getDocs(query(col, where('createdAt', '<', at), orderBy('createdAt', 'desc'), limit(before))),
    getDocs(query(col, where('createdAt', '>', at), orderBy('createdAt', 'asc'), limit(after)))
  ]);
  const toItem = (d) => ({ id: d.id, ...d.data() });
  return { messages: [...b.docs.map(toItem).reverse(), target, ...a.docs.map(toItem)] };
}

// ---------- History: what's happened with this person before ----------

// Staff only. Every report about this person's messages and every action taken on them.
export async function getUserModerationHistory(uid) {
  const [reports, actions] = await Promise.all([
    getDocs(query(collection(db, 'messageReports'), where('messageAuthorId', '==', uid))),
    getDocs(query(collection(db, 'moderation'), where('uid', '==', uid)))
  ]);
  return {
    reports: reports.docs.map((d) => ({ id: d.id, ...d.data() })),
    actions: actions.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => msOf(y.createdAt) - msOf(x.createdAt))
  };
}

// "2 earlier reports · 1 warning · muted once" (counting only things other than this report).
export function historySummary(history, currentReportIds = []) {
  if (!history) return '';
  const earlier = history.reports.filter((r) => !currentReportIds.includes(r.id)).length;
  const count = (type) => history.actions.filter((a) => a.type === type).length;
  const parts = [];
  parts.push(earlier ? `${earlier} earlier ${earlier === 1 ? 'report' : 'reports'}` : 'No earlier reports');
  const w = count('warning');
  if (w) parts.push(`${w} ${w === 1 ? 'warning' : 'warnings'}`);
  const m = count('mute');
  if (m) parts.push(m === 1 ? 'muted once' : `muted ${m} times`);
  const r = count('removed');
  if (r) parts.push(`${r} ${r === 1 ? 'message' : 'messages'} removed`);
  return parts.join(' · ');
}

// ---------- Grouping: one card per reported message ----------

// Several people reporting the same message become one group.
export function groupReports(reports) {
  const map = new Map();
  for (const r of reports) {
    const key = `${r.clubId}_${r.messageId}`;
    if (!map.has(key)) map.set(key, { key, clubId: r.clubId, clubName: r.clubName, messageId: r.messageId, messageText: r.messageText, authorId: r.messageAuthorId, authorName: r.messageAuthorName || 'Member', reports: [] });
    map.get(key).reports.push(r);
  }
  const groups = [...map.values()];
  for (const g of groups) {
    const reasons = {};
    g.reports.forEach((r) => (reasons[r.reason] = (reasons[r.reason] || 0) + 1));
    g.reasons = Object.entries(reasons).sort((a, b) => b[1] - a[1]); // [[reason, count]]
    g.latest = Math.max(...g.reports.map((r) => msOf(r.createdAt)));
  }
  return groups.sort((a, b) => b.latest - a.latest);
}

// ---------- Taking action ----------

// actions: { remove: bool, penalty: 'none' | 'warning' | 'mute', muteScope: 'club' | 'all',
//            muteLength: '24h' | '7d' | '30d', reason: string }
export async function moderateReportGroup(group, actions, actor) {
  assertPermission(isStaff(actor), '403 Forbidden: only Staff can take action on reports.');
  const reason = (actions.reason || '').trim();
  if (!reason) throw new Error('Add a reason. The person will see it.');
  if (!actions.remove && actions.penalty === 'none') throw new Error('Pick at least one action, or dismiss the report.');

  const by = { by: actor.uid, byName: actor.name || 'Staff' };
  const base = {
    uid: group.authorId,
    userName: group.authorName || 'Member',
    clubId: group.clubId,
    clubName: group.clubName || '',
    messageId: group.messageId,
    messageText: (group.messageText || '').slice(0, 1000),
    reason,
    ...by,
    createdAt: serverTimestamp(),
    acknowledgedAt: null
  };
  const done = [];

  if (actions.remove) {
    await updateDoc(doc(db, 'clubs', group.clubId, 'messages', group.messageId), {
      removed: { ...by, reason, at: serverTimestamp() }
    });
    await addDoc(collection(db, 'moderation'), { ...base, type: 'removed' });
    done.push('removed the message');
  }

  if (actions.penalty === 'warning') {
    await addDoc(collection(db, 'moderation'), { ...base, type: 'warning' });
    done.push('warned');
  }

  if (actions.penalty === 'mute') {
    const length = MUTE_LENGTHS.find((l) => l.id === actions.muteLength) || MUTE_LENGTHS[0];
    const until = Timestamp.fromMillis(Date.now() + length.ms);
    const scope = actions.muteScope === 'all' ? 'all' : 'club';
    const muteRef = doc(db, 'chatMutes', group.authorId);
    const current = await getDoc(muteRef);
    const data = current.exists() ? current.data() : {};
    const entry = { until, reason, clubName: scope === 'all' ? '' : group.clubName || '' };
    // A new mute never shortens a longer one that's already running.
    const keepLonger = (old) => (old && msOf(old.until) > until.toMillis() ? old : entry);
    const next =
      scope === 'all'
        ? { ...data, all: keepLonger(data.all) }
        : { ...data, clubs: { ...(data.clubs || {}), [group.clubId]: keepLonger(data.clubs?.[group.clubId]) } };
    await setDoc(muteRef, { ...next, uid: group.authorId, updatedAt: serverTimestamp() });
    await addDoc(collection(db, 'moderation'), { ...base, type: 'mute', scope, muteLength: length.id, until });
    done.push(`muted ${scope === 'all' ? 'in all clubs' : 'in this club'} for ${length.label}`);
  }

  await closeReports(group, 'reviewed', actor);
  await logAudit({
    actor,
    action: 'moderate_message',
    target: `${group.authorName || 'Member'} (${group.clubName || 'club'})`,
    targetType: 'message report',
    details: `${done.join(', ')} - ${reason}`
  });
}

export async function dismissReportGroup(group, actor) {
  assertPermission(isStaff(actor), '403 Forbidden: only Staff can review message reports.');
  await closeReports(group, 'dismissed', actor);
  await logAudit({
    actor,
    action: 'report_dismissed',
    target: group.clubName || 'club',
    targetType: 'message report',
    details: `message by ${group.authorName || 'Member'} (${group.reports.length} ${group.reports.length === 1 ? 'report' : 'reports'})`
  });
}

async function closeReports(group, status, actor) {
  const batch = writeBatch(db);
  group.reports.forEach((r) =>
    batch.update(doc(db, 'messageReports', r.id), { status, reviewedBy: actor.uid, reviewedAt: serverTimestamp() })
  );
  await batch.commit();
}

// ---------- What the person sees ----------

// Their own notices (removed message / warning / mute), newest first.
export function listenToMyModeration(uid, callback) {
  return onSnapshot(
    query(collection(db, 'moderation'), where('uid', '==', uid)),
    (snap) =>
      callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => msOf(b.createdAt) - msOf(a.createdAt))),
    () => callback([])
  );
}

export async function acknowledgeNotice(id) {
  await updateDoc(doc(db, 'moderation', id), { acknowledgedAt: serverTimestamp() });
}

// Their mutes: { all: {until, reason} | undefined, clubs: { clubId: {until, reason} } }.
export function listenToMyMutes(uid, callback) {
  return onSnapshot(
    doc(db, 'chatMutes', uid),
    (snap) => callback(snap.exists() ? snap.data() : null),
    () => callback(null)
  );
}

// The mute that applies to this club right now (the longer one if both), or null.
export function activeMute(mutes, clubId, now = Date.now()) {
  if (!mutes) return null;
  const list = [mutes.all, mutes.clubs?.[clubId]].filter((m) => m && msOf(m.until) > now);
  if (!list.length) return null;
  return list.sort((a, b) => msOf(b.until) - msOf(a.until))[0];
}

export const untilText = (m) =>
  new Date(msOf(m.until)).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
