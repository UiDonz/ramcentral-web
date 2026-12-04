// Farmingdale's school year, used for club budgets and the expense history.
//
// A school year runs Aug 15 - Aug 14 and is labeled by its two calendar years
// ("2026-27"). The cut sits in the gap between the last summer session (early
// August) and Fall classes (late August), so every purchase lands in exactly
// one year and one period. The yearly SGA allocation resets on Aug 15.
//
// Farmingdale's exact dates move a few days each year; the boundaries below are
// the only place to change them. Each period starts on [month (1-12), day].
export const YEAR_STARTS = [8, 15]; // Aug 15

export const PERIODS = [
  { id: 'fall', label: 'Fall', start: [8, 15] }, //   Aug 15 - Dec 31 (classes ~Aug 31 - Dec 21)
  { id: 'winter', label: 'Winter', start: [1, 1] }, // Jan 1 - Jan 21 (winter session ~Jan 5-21)
  { id: 'spring', label: 'Spring', start: [1, 22] }, // Jan 22 - May 20 (classes ~Jan 25 - May 19)
  { id: 'summer', label: 'Summer', start: [5, 21] } //  May 21 - Aug 14 (summer sessions)
];

// Firestore Timestamp, Date, millis or null (a write still on its way = now).
export function toDate(v) {
  if (!v) return new Date();
  if (v instanceof Date) return v;
  if (typeof v.toDate === 'function') return v.toDate();
  if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
  return new Date(v);
}

const md = (d) => (d.getMonth() + 1) * 100 + d.getDate();
const startMd = ([m, dd]) => m * 100 + dd;

// The school year a date belongs to, as the calendar year it started in
// (Sep 2026 -> 2026, Mar 2027 -> 2026).
export function schoolYearOf(value) {
  const d = toDate(value);
  return md(d) >= startMd(YEAR_STARTS) ? d.getFullYear() : d.getFullYear() - 1;
}

export const currentSchoolYear = () => schoolYearOf(new Date());

export const schoolYearLabel = (y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;

// 'fall' | 'winter' | 'spring' | 'summer'
export function periodOf(value) {
  const v = md(toDate(value));
  if (v >= startMd(PERIODS[0].start)) return 'fall';
  if (v >= startMd(PERIODS[3].start)) return 'summer';
  if (v >= startMd(PERIODS[2].start)) return 'spring';
  return 'winter';
}

export const periodLabel = (id) => PERIODS.find((p) => p.id === id)?.label || '';

// Is this record (anything with a createdAt) in the given school year?
export const inSchoolYear = (r, year = currentSchoolYear()) => schoolYearOf(r.createdAt) === year;
