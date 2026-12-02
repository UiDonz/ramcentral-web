// Firestore-backed club chat (clubs/{clubId}/messages). Every message has a `type`:
//   'text' (or no type, for older messages) - a plain chat message
//   'poll'         - an iPhone-style poll: { poll: { question, options:[{id,text,by}], allowAdd, closed }, votes }
//   'announcement' - a card posted automatically when an officer posts an announcement
//                    (doc id 'ann_<announcementId>', see postAnnouncement in services/clubs.js)
// Reactions live on the message as reactions.{uid} = { n: name, e: ['heart'] } (one each), and poll
// votes as votes.{uid} = { n: name, o: optionId }, so each person only ever writes their own
// entry (enforced in firestore.rules) and showing who reacted/voted costs no extra reads.
import { collection, addDoc, doc, updateDoc, query, orderBy, limit, onSnapshot, serverTimestamp, deleteField } from 'firebase/firestore';
import { db } from '../firebase';

// Most recent N messages: enough scrollback without loading a club's whole history.
const MESSAGE_PAGE_SIZE = 200;

// The reaction set, like iPhone tapbacks. `key` is what's stored; `emoji` is what's shown.
export const REACTIONS = [
  { key: 'heart', emoji: '❤️', label: 'Love' },
  { key: 'like', emoji: '👍', label: 'Like' },
  { key: 'dislike', emoji: '👎', label: 'Dislike' },
  { key: 'laugh', emoji: '😂', label: 'Ha ha' },
  { key: 'wow', emoji: '‼️', label: 'Emphasize' },
  { key: 'question', emoji: '❓', label: 'Question' }
];
export const POLL_MAX_OPTIONS = 6;

const messagesCol = (clubId) => collection(db, 'clubs', clubId, 'messages');
const messageDoc = (clubId, id) => doc(db, 'clubs', clubId, 'messages', id);

// Newest MESSAGE_PAGE_SIZE messages, shown oldest-first. (Ordering ascending with a limit
// returned the OLDEST 200, so a busy chat stopped showing new messages.)
export function listenToClubMessages(clubId, callback, onError) {
  const q = query(messagesCol(clubId), orderBy('createdAt', 'desc'), limit(MESSAGE_PAGE_SIZE));
  return onSnapshot(
    q,
    (snap) => {
      // 'estimate' gives a just-posted message (or announcement card) a local time instead of
      // null until the server confirms it, so it sorts as the newest message right away.
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      const ms = (m) => (m.createdAt?.toMillis ? m.createdAt.toMillis() : Number.MAX_SAFE_INTEGER);
      callback(items.sort((a, b) => ms(a) - ms(b)));
    },
    (err) => {
      console.error(`[messaging] listenToClubMessages("${clubId}") failed:`, err);
      if (onError) onError(err);
    }
  );
}

export async function sendClubMessage(clubId, { uid, name, text }) {
  const trimmed = (text || '').trim();
  if (!trimmed) return;
  await addDoc(messagesCol(clubId), {
    type: 'text',
    text: trimmed,
    authorId: uid,
    authorName: name || 'Member',
    createdAt: serverTimestamp()
  });
}

// One reaction per person, like iPhone tapbacks: picking a different one swaps it, and
// picking the same one again takes it back.
export async function toggleReaction(clubId, message, { uid, name }, key) {
  const current = myReaction(message, uid);
  await updateDoc(messageDoc(clubId, message.id), {
    [`reactions.${uid}`]: current === key ? deleteField() : { n: name || 'Member', e: [key] }
  });
}

// This person's reaction on a message, or null. (If an older message somehow holds more
// than one, the most recent one counts.)
export function myReaction(message, uid) {
  const e = message.reactions?.[uid]?.e || [];
  return e.length ? e[e.length - 1] : null;
}

// Groups a message's reactions for display: [{ key, emoji, count, names, mine }], most used first.
export function summarizeReactions(message, uid) {
  const byKey = {};
  for (const [who, r] of Object.entries(message.reactions || {})) {
    const e = r.e || [];
    for (const key of e.slice(-1)) {
      const entry = (byKey[key] = byKey[key] || { key, names: [], mine: false });
      if (who === uid) {
        entry.mine = true;
        entry.names.unshift('You');
      } else entry.names.push(r.n || 'Member');
    }
  }
  return REACTIONS.filter((r) => byKey[r.key])
    .map((r) => ({ ...byKey[r.key], emoji: r.emoji, count: byKey[r.key].names.length }))
    .sort((a, b) => b.count - a.count);
}

const newOptionId = () => Math.random().toString(36).slice(2, 9);

export async function createPoll(clubId, { uid, name }, { question, options, allowAdd }) {
  const q = (question || '').trim();
  const opts = options.map((o) => o.trim()).filter(Boolean).slice(0, POLL_MAX_OPTIONS);
  if (!q) throw new Error('Add a question for the poll.');
  if (opts.length < 2) throw new Error('A poll needs at least 2 options.');
  await addDoc(messagesCol(clubId), {
    type: 'poll',
    text: q,
    authorId: uid,
    authorName: name || 'Member',
    poll: { question: q, options: opts.map((text) => ({ id: newOptionId(), text, by: uid })), allowAdd: !!allowAdd, closed: false },
    votes: {},
    createdAt: serverTimestamp()
  });
}

// One vote per person: picking another option moves the vote, picking yours again removes it.
export async function votePoll(clubId, message, { uid, name }, optionId) {
  const current = message.votes?.[uid]?.o;
  await updateDoc(messageDoc(clubId, message.id), {
    [`votes.${uid}`]: current === optionId ? deleteField() : { n: name || 'Member', o: optionId }
  });
}

export async function addPollOption(clubId, message, { uid }, text) {
  const t = (text || '').trim();
  if (!t) return;
  const options = message.poll?.options || [];
  if (options.length >= POLL_MAX_OPTIONS + 6) throw new Error('This poll has as many options as it can hold.');
  if (options.some((o) => o.text.toLowerCase() === t.toLowerCase())) throw new Error('That option is already on the poll.');
  await updateDoc(messageDoc(clubId, message.id), { 'poll.options': [...options, { id: newOptionId(), text: t, by: uid }] });
}

export async function closePoll(clubId, message) {
  await updateDoc(messageDoc(clubId, message.id), { 'poll.closed': true });
}
