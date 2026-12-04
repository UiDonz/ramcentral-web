import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { SPEND_CATEGORIES, SPEND_STATUS, CATEGORY_GROUPS, categoryOf, payMethodOf } from '../../data/moneyRules';
import { allocationOf } from '../../services/clubMoney';
import {
  PERIODS,
  toDate,
  schoolYearOf,
  currentSchoolYear,
  schoolYearLabel,
  periodOf,
  periodLabel
} from '../../data/schoolYear';
import { money, StatusPill } from './SpendBits';
import FoldSection from '../FoldSection';

// "Expense history" on a club's Finances tab: every dollar the club has asked
// for or spent, from both places money is tracked -
//   - spending requests against the yearly SGA allocation (spendRequests), and
//   - the extra funds expense log (clubs/{id}/expenses).
// Organized by school year (Aug 15 - Aug 14, see data/schoolYear.js), with
// filters and an Excel (.xlsx) download of exactly what's showing.

// Spending request steps that mean the money is actually out the door.
const SPENT = ['purchased', 'receipts', 'returned', 'processing', 'paid'];

const STATUS_OPTIONS = [
  ...Object.entries(SPEND_STATUS).map(([id, s]) => ({ id, label: s.label })),
  { id: 'logged', label: 'Logged (extra funds)' }
];

const SORTS = {
  newest: (a, b) => b.date - a.date,
  oldest: (a, b) => a.date - b.date,
  amount: (a, b) => b.amount - a.amount
};

// One shape for both kinds of record.
function toRows(spend, expenses) {
  const rows = spend.map((r) => {
    const date = toDate(r.createdAt);
    return {
      id: `s-${r.id}`,
      date,
      year: schoolYearOf(date),
      period: periodOf(date),
      type: 'budget',
      typeLabel: 'Yearly budget',
      item: r.item || '',
      category: r.category || '',
      categoryLabel: categoryOf(r.category)?.label || '',
      vendor: r.vendor || '',
      payLabel: payMethodOf(r.payMethod)?.label || '',
      amount: Number(r.amount) || 0,
      status: r.status || 'requested',
      by: r.requestedByName || ''
    };
  });
  expenses.forEach((x) => {
    const date = toDate(x.createdAt);
    rows.push({
      id: `x-${x.id}`,
      date,
      year: schoolYearOf(date),
      period: periodOf(date),
      type: 'extra',
      typeLabel: 'Extra funds',
      item: x.description || 'Expense',
      category: '',
      categoryLabel: '',
      vendor: '',
      payLabel: '',
      amount: Number(x.amount) || 0,
      status: 'logged',
      by: x.loggedByName || ''
    });
  });
  return rows;
}

const statusText = (s) => (s === 'logged' ? 'Logged' : SPEND_STATUS[s]?.label || s);

// Excel export. write-excel-file is only loaded when someone clicks Download, so it
// adds nothing to the app's normal load.
const XL_GREEN = '#1C3D2E';
const head = (text) => ({ value: text, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: XL_GREEN });
const dollars = (n) => ({ value: n, type: Number, format: '$#,##0.00' });
// Excel stores dates without a time zone, so pass the calendar day as UTC midnight;
// otherwise a purchase late in the evening could show up as the next day.
const dayOf = (d) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

function expensesSheet(rows) {
  const header = ['Date', 'School year', 'Semester', 'Type', 'Item', 'Category', 'Vendor', 'Payment method', 'Amount', 'Status', 'Filed by'].map(head);
  const data = rows.map((r) => [
    { value: dayOf(r.date), type: Date, format: 'mmm d, yyyy', align: 'left' },
    schoolYearLabel(r.year),
    periodLabel(r.period),
    r.typeLabel,
    r.item,
    r.categoryLabel || null,
    r.vendor || null,
    r.payLabel || null,
    r.status === 'denied' ? { ...dollars(r.amount), textColor: '#999999', textDecoration: { strikethrough: true } } : dollars(r.amount),
    statusText(r.status),
    r.by || null
  ]);
  const total = rows.filter((r) => r.status !== 'denied').reduce((n, r) => n + r.amount, 0);
  const totalRow = [
    { value: 'Total (not counting denied)', fontWeight: 'bold', columnSpan: 8 },
    null, null, null, null, null, null, null,
    { ...dollars(total), fontWeight: 'bold' },
    null,
    null
  ];
  return {
    sheet: 'Expenses',
    data: [header, ...data, [], totalRow],
    columns: [14, 11, 10, 14, 36, 22, 24, 24, 13, 26, 20].map((width) => ({ width })),
    stickyRowsCount: 1,
    orientation: 'landscape'
  };
}

function summarySheet({ clubName, yearLabel, scope, totals, categories }) {
  const row = (label, value) => [{ value: label }, dollars(value)];
  return {
    sheet: 'Summary',
    data: [
      [{ value: `${clubName} - expenses ${yearLabel}`, fontWeight: 'bold', fontSize: 14 }],
      [{ value: scope, fontStyle: 'italic', textColor: '#666666' }],
      [],
      [head('Yearly budget'), head('Amount')],
      row('Budget for the year', totals.allocation),
      row('Spent', totals.spent),
      row('Approved, not bought yet', totals.approved),
      row('Waiting for Staff', totals.waiting),
      [{ value: 'Left', fontWeight: 'bold' }, { ...dollars(totals.left), fontWeight: 'bold' }],
      [],
      row('Extra funds spent', totals.extraSpent),
      [],
      [head('Spending by category'), head('Amount'), head('Yearly limit')],
      ...categories.map((c) => [{ value: c.label }, dollars(c.used), c.limit ? dollars(c.limit) : 'No limit'])
    ],
    columns: [{ width: 30 }, { width: 14 }, { width: 14 }]
  };
}

async function downloadXlsx(name, sheets) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const blob = await writeExcelFile(sheets).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExpenseHistory({ club, spend, expenses }) {
  const thisYear = currentSchoolYear();
  const [year, setYear] = useState(thisYear);
  const [period, setPeriod] = useState('all');
  const [category, setCategory] = useState('all');
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');

  const rows = useMemo(() => toRows(spend, expenses), [spend, expenses]);

  // Every school year the club has records in, plus the current one, newest first.
  const years = useMemo(
    () => [...new Set([thisYear, ...rows.map((r) => r.year)])].sort((a, b) => b - a),
    [rows, thisYear]
  );

  const yearRows = rows.filter((r) => r.year === year);

  // The year's totals (the allocation is yearly, so these ignore the other filters).
  const budgetRows = yearRows.filter((r) => r.type === 'budget' && r.status !== 'denied');
  const sum = (list) => list.reduce((n, r) => n + r.amount, 0);
  const allocation = allocationOf(club);
  const spent = sum(budgetRows.filter((r) => SPENT.includes(r.status)));
  const approved = sum(budgetRows.filter((r) => r.status === 'approved'));
  const waiting = sum(budgetRows.filter((r) => r.status === 'requested'));
  const left = allocation - spent - approved - waiting;
  const extraSpent = sum(yearRows.filter((r) => r.type === 'extra'));

  const q = search.trim().toLowerCase();
  const shown = yearRows
    .filter((r) => period === 'all' || r.period === period)
    .filter((r) => category === 'all' || (category === 'none' ? !r.category : r.category === category))
    .filter((r) => type === 'all' || r.type === type)
    .filter((r) => status === 'all' || r.status === status)
    .filter((r) => !q || [r.item, r.vendor, r.by, r.categoryLabel].some((v) => v.toLowerCase().includes(q)))
    .sort(SORTS[sort]);
  const shownTotal = sum(shown.filter((r) => r.status !== 'denied'));

  const filtered = period !== 'all' || category !== 'all' || type !== 'all' || status !== 'all' || q;
  function clearFilters() {
    setPeriod('all');
    setCategory('all');
    setType('all');
    setStatus('all');
    setSearch('');
  }

  const [exporting, setExporting] = useState(false);
  async function exportExcel() {
    const safe = (club.name || 'Club').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '');
    const part = period === 'all' ? '' : `_${periodLabel(period)}`;
    const filters = [
      period !== 'all' && periodLabel(period),
      category !== 'all' && (category === 'none' ? 'No category' : categoryOf(category)?.label),
      type !== 'all' && (type === 'budget' ? 'Yearly budget' : 'Extra funds'),
      status !== 'all' && statusText(status),
      q && `search "${search.trim()}"`
    ].filter(Boolean);
    setExporting(true);
    try {
      await downloadXlsx(`${safe}_expenses_${schoolYearLabel(year)}${part}.xlsx`, [
        expensesSheet(shown),
        summarySheet({
          clubName: club.name || 'Club',
          yearLabel: schoolYearLabel(year),
          scope: filters.length
            ? `Expenses sheet filtered by: ${filters.join(', ')}. Totals below are for the whole year.`
            : 'Everything for the school year.',
          totals: { allocation, spent, approved, waiting, left, extraSpent },
          categories: CATEGORY_GROUPS.map((g) => ({
            label: g.label,
            used: sum(budgetRows.filter((r) => g.cats.includes(r.category))),
            limit: g.limit
          }))
        })
      ]);
    } finally {
      setExporting(false);
    }
  }

  return (
    <FoldSection id="fin-history" title="Expense history" className="expense-history">
      <div className="xh-head">
        <div>
          <p className="page-subtitle">
            Everything the club has asked for or spent, by school year (mid-August to mid-August).
          </p>
        </div>
        <label className="xh-year">
          School year
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {schoolYearLabel(y)}
                {y === thisYear ? ' (this year)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="stat-tile-row xh-tiles">
        <div className="stat-tile">
          <div className="stat-tile-value" style={left < 0 ? { color: 'var(--danger)' } : undefined}>
            {money(left)}
          </div>
          <div className="stat-tile-label">Left of {money(allocation)}</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-value">{money(spent)}</div>
          <div className="stat-tile-label">Spent</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-value">{money(approved)}</div>
          <div className="stat-tile-label">Approved, not bought</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-value">{money(waiting)}</div>
          <div className="stat-tile-label">Waiting for Staff</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-value">{money(extraSpent)}</div>
          <div className="stat-tile-label">Extra funds spent</div>
        </div>
      </div>

      <h3 className="xh-sub">Spending by category</h3>
      <div className="cat-bars">
        {CATEGORY_GROUPS.map((g) => {
          const used = sum(budgetRows.filter((r) => g.cats.includes(r.category)));
          const pct = g.limit ? Math.min(100, (used / g.limit) * 100) : 0;
          return (
            <div key={g.id} className="cat-bar">
              <span className="cat-name">{g.label}</span>
              <span className="meter thin">
                <span style={{ width: `${pct}%` }} />
              </span>
              <span className="cat-of">
                {money(used)} {g.limit ? `of ${money(g.limit)}` : ''}
              </span>
            </div>
          );
        })}
      </div>

      <div className="xh-filters" role="group" aria-label="Filter expenses">
        <label>
          Semester
          <select value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="all">All year</option>
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All categories</option>
            {SPEND_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
            <option value="none">No category (extra funds)</option>
          </select>
        </label>
        <label>
          Type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All types</option>
            <option value="budget">Yearly budget</option>
            <option value="extra">Extra funds</option>
          </select>
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="amount">Highest amount</option>
          </select>
        </label>
        <label className="xh-search">
          Search
          <span className="xh-search-box">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Item, vendor or name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </span>
        </label>
      </div>

      <div className="xh-bar">
        <span>
          {shown.length} {shown.length === 1 ? 'item' : 'items'} · {money(shownTotal)}
          {filtered && (
            <button type="button" className="link-button xh-clear" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </span>
        <button type="button" className="secondary" onClick={exportExcel} disabled={shown.length === 0 || exporting}>
          <Download size={15} aria-hidden="true" /> {exporting ? 'Preparing...' : 'Download Excel'}
        </button>
      </div>

      {shown.length === 0 ? (
        <p className="empty-state">
          {yearRows.length === 0 ? `Nothing in ${schoolYearLabel(year)} yet.` : 'Nothing matches these filters.'}
        </p>
      ) : (
        <ul className="xh-list">
          {shown.map((r) => (
            <li key={r.id} className={`xh-row${r.status === 'denied' ? ' denied' : ''}`}>
              <div className="xh-date">
                {r.date.toLocaleDateString([], { month: 'short', day: 'numeric' })}
                <small>{periodLabel(r.period)}</small>
              </div>
              <div className="xh-main">
                <div className="xh-item">{r.item}</div>
                <div className="pw-sub">
                  {[r.typeLabel, r.categoryLabel, r.vendor, r.by && `by ${r.by}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="xh-right">
                <div className="xh-amount">{money(r.amount)}</div>
                {r.status === 'logged' ? (
                  <span className="status-pill status-active">Logged</span>
                ) : (
                  <StatusPill status={r.status} />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </FoldSection>
  );
}
