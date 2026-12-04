// Per-user appearance/layout preferences, saved as one `settings` field on users/{uid}.
// DEFAULT_SETTINGS covers anyone who never opened Settings.
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
export const DEFAULT_SETTINGS = {
  theme: 'light',
  accent: 'forest',
  fontSize: 'default',
  // Order of the Clubs page sections; falls back to this order if none is saved.
  homeLayout: ['myClubs', 'myRsvps', 'pendingMine', 'browseClubs', 'calendar'],
  // Background photos live in users/{uid}/backgroundImages (see services/background.js);
  // these fields only say how to use them.
  // backgroundMode: 'off' (default), 'static' (one photo) or 'fade' (rotates a chosen set).
  backgroundMode: 'off',
  backgroundStaticImageId: null,
  backgroundFadeImageIds: [],
  // Club calendar on the Clubs page: also show events from clubs you haven't joined.
  calendarAllClubs: false,
  // Events page: 'all' clubs or only 'mine'.
  eventsScope: 'all',
  // Collapsible sections (components/FoldSection.jsx): { sectionId: false } for folded
  // ones. Saved to the account so folds follow you to every device.
  foldState: {}
};
export const HOME_SECTIONS = DEFAULT_SETTINGS.homeLayout;
// A saved order from before every section could move (just myClubs/browseClubs) gets the
// missing sections added where they used to sit: Waiting for approval right under Your
// clubs, the calendar at the bottom. Unknown keys are dropped.
export function normalizeHomeLayout(saved) {
  const order = (Array.isArray(saved) ? saved : []).filter((k, i, a) => HOME_SECTIONS.includes(k) && a.indexOf(k) === i);
  if (!order.includes('myClubs')) order.unshift('myClubs');
  if (!order.includes('pendingMine')) order.splice(order.indexOf('myClubs') + 1, 0, 'pendingMine');
  if (!order.includes('myRsvps')) order.splice(order.indexOf('myClubs') + 1, 0, 'myRsvps');
  for (const k of HOME_SECTIONS) if (!order.includes(k)) order.push(k);
  return order;
}
export function mergeSettings(saved) {
  const merged = { ...DEFAULT_SETTINGS, ...(saved || {}) };
  merged.homeLayout = normalizeHomeLayout(merged.homeLayout);
  if (!merged.foldState || typeof merged.foldState !== 'object') merged.foldState = {};
  // Migrates the old backgroundEnabled toggle so existing users keep their background.
  if (saved && saved.backgroundEnabled && !saved.backgroundMode) {
    merged.backgroundMode = 'fade';
  }
  return merged;
}
export async function saveUserSettings(uid, settings) {
  await updateDoc(doc(db, 'users', uid), { settings });
}
