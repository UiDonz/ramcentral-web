import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, ChevronDown, Search, X } from 'lucide-react';
import {
  groupReports,
  getMessageContext,
  getUserModerationHistory,
  historySummary,
  moderateReportGroup,
  dismissReportGroup,
  MUTE_LENGTHS
} from '../services/moderation';
import { REPORT_REASONS } from '../services/reports';

// Command Center > Reports. One card per reported message (several reports of the same
// message are grouped), with the conversation around it, the sender's history, and the
// actions Staff can take (services/moderation.js).

function when(ts) {
  const ms = ts?.toMillis ? ts.toMillis() : ts?.seconds != null ? ts.seconds * 1000 : null;
  return ms ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

function Conversation({ group }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let live = true;
    getMessageContext(group.clubId, group.messageId)
      .then((r) => live && setState(r))
      .catch(() => live && setState({ error: true }));
    return () => {
      live = false;
    };
  }, [group.clubId, group.messageId]);
  if (state.loading) return <p className="empty-state">Loading the conversation...</p>;
  if (state.error) return <p className="form-error">Couldn't load the conversation.</p>;
  if (state.missing) return <p className="empty-state">That message is no longer in the chat.</p>;
  return (
    <ol className="mod-convo">
      {state.messages.map((m) => (
        <li key={m.id} className={`${m.id === group.messageId ? 'reported' : ''}${m.removed ? ' removed' : ''}`}>
          <div className="mod-convo-who">
            <strong>{m.authorName || 'Member'}</strong>
            <span>{when(m.createdAt)}</span>
            {m.id === group.messageId && <span className="badge">Reported</span>}
            {m.removed && <span className="badge">Removed</span>}
          </div>
          <p>{m.type === 'poll' ? `Poll: ${m.poll?.question || m.text}` : m.type === 'announcement' ? `Announcement: ${m.text || ''}` : m.text}</p>
        </li>
      ))}
    </ol>
  );
}

function ReportGroupCard({ group, actor, onError }) {
  const [collapsed, setCollapsed] = useState(true);
  const [showConvo, setShowConvo] = useState(true);
  const [history, setHistory] = useState(null);
  const [remove, setRemove] = useState(false);
  const [penalty, setPenalty] = useState('none');
  const [muteScope, setMuteScope] = useState('club');
  const [muteLength, setMuteLength] = useState('24h');
  const [reason, setReason] = useState(group.reasons[0]?.[0] || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getUserModerationHistory(group.authorId).then(setHistory).catch(() => setHistory(null));
  }, [group.authorId]);

  const ids = group.reports.map((r) => r.id);
  const names = [...new Set(group.reports.map((r) => r.reporterName || 'Member'))];

  async function run(fn) {
    setBusy(true);
    onError(null);
    try {
      await fn();
    } catch (err) {
      onError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="report-card">
      <div className="report-card-meta">
        {group.reasons.map(([r, n]) => (
          <span key={r} className="badge">
            {r}
            {n > 1 ? ` ×${n}` : ''}
          </span>
        ))}
        <Link to={`/clubs/${group.clubId}`}>{group.clubName || 'Club'}</Link>
        <span>{when({ toMillis: () => group.latest })}</span>
        <button
          type="button"
          className="report-card-collapse"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand report' : 'Collapse report'}
          title={collapsed ? 'Expand' : 'Collapse'}
        >
          <ChevronDown size={18} aria-hidden="true" className={collapsed ? '' : 'open'} />
        </button>
      </div>
      <blockquote className="report-card-quote">{group.messageText}</blockquote>
      <div className="report-card-people">
        Sent by <strong>{group.authorName}</strong> &middot; reported by {names.join(', ')}
        {group.reports.length > 1 ? ` (${group.reports.length} reports)` : ''}
      </div>
      {!collapsed && (
      <>
      <div className="mod-history">
        <strong>{group.authorName}'s history:</strong>{' '}
        {history ? historySummary(history, ids) : 'Loading...'}
      </div>

      <button type="button" className="link-button mod-convo-toggle" onClick={() => setShowConvo((v) => !v)} aria-expanded={showConvo}>
        <MessageSquare size={15} aria-hidden="true" /> {showConvo ? 'Hide' : 'Show'} the conversation
        <ChevronDown size={15} aria-hidden="true" className={showConvo ? 'open' : ''} />
      </button>
      {showConvo && <Conversation group={group} />}

      <div className="mod-actions">
        <label className="checkbox-label">
          <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
          Remove the message from the chat
        </label>
        <div className="mod-penalty" role="radiogroup" aria-label="Action for the person">
          {[
            ['none', 'No action for the person'],
            ['warning', 'Warn them'],
            ['mute', 'Mute them']
          ].map(([id, label]) => (
            <label key={id} className="checkbox-label">
              <input type="radio" name={`pen-${group.key}`} checked={penalty === id} onChange={() => setPenalty(id)} />
              {label}
            </label>
          ))}
        </div>
        {penalty === 'mute' && (
          <div className="mod-mute">
            <label>
              Where
              <select value={muteScope} onChange={(e) => setMuteScope(e.target.value)}>
                <option value="club">In {group.clubName || 'this club'} only</option>
                <option value="all">In every club chat</option>
              </select>
            </label>
            <label>
              How long
              <select value={muteLength} onChange={(e) => setMuteLength(e.target.value)}>
                {MUTE_LENGTHS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <label>
          Reason (the person will see this)
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Harassing another member" maxLength={300} />
        </label>
        <div className="form-actions">
          <button
            type="button"
            disabled={busy || (!remove && penalty === 'none')}
            onClick={() => run(() => moderateReportGroup(group, { remove, penalty, muteScope, muteLength, reason }, actor))}
          >
            {busy ? 'Saving...' : 'Take action'}
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => run(() => dismissReportGroup(group, actor))}>
            Dismiss - nothing wrong
          </button>
        </div>
      </div>
      </>
      )}
    </div>
  );
}

// The club filter: looks like the other dropdowns, but opens a list with a search box on top.
function ClubPicker({ clubs, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef(null);
  const search = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    search.current?.focus();
    const onDown = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const options = [['all', 'All clubs'], ...clubs];
  const needle = q.trim().toLowerCase();
  const matches = needle ? options.filter(([id, name]) => id !== 'all' && name.toLowerCase().includes(needle)) : options;
  const label = options.find(([id]) => id === value)?.[1] || 'All clubs';
  const pick = (id) => {
    onChange(id);
    setOpen(false);
    setQ('');
  };

  return (
    <div className="club-pick" ref={box}>
      <button
        type="button"
        className={`club-pick-btn${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="sr-only">Club: </span>
        {label}
      </button>
      {open && (
        <div className="club-pick-pop">
          <label className="club-pick-search">
            <span className="sr-only">Search clubs</span>
            <Search size={14} aria-hidden="true" />
            <input
              ref={search}
              type="search"
              placeholder="Search clubs"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches[0]) {
                  e.preventDefault();
                  pick(matches[0][0]);
                }
              }}
            />
          </label>
          <ul role="listbox" aria-label="Clubs">
            {matches.map(([id, name]) => (
              <li key={id}>
                <button type="button" role="option" aria-selected={id === value} className={id === value ? 'sel' : ''} onClick={() => pick(id)}>
                  {name}
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="club-pick-none">No clubs match</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

const PAGE = 20;
const NO_FILTER = { q: '', club: 'all', reason: 'all', sort: 'most' };

export default function ReportsPanel({ reports, actor }) {
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState(NO_FILTER);
  const [shown, setShown] = useState(PAGE);
  const groups = useMemo(() => groupReports(reports), [reports]);

  const clubs = useMemo(
    () => [...new Map(groups.map((g) => [g.clubId, g.clubName || 'Club'])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    [groups]
  );
  // Every reason a member can pick, plus any older reason still on an open report.
  const reasons = useMemo(() => {
    const extra = [...new Set(groups.flatMap((g) => g.reasons.map(([r]) => r)))].filter((r) => !REPORT_REASONS.includes(r));
    return [...REPORT_REASONS, ...extra.sort()];
  }, [groups]);

  const visible = useMemo(() => {
    const q = filter.q.trim().toLowerCase();
    const list = groups.filter((g) => {
      if (filter.club !== 'all' && g.clubId !== filter.club) return false;
      if (filter.reason !== 'all' && !g.reasons.some(([r]) => r === filter.reason)) return false;
      if (q) {
        const names = g.reports.map((r) => r.reporterName || '');
        if (![g.messageText, g.authorName, g.clubName, ...names].some((v) => (v || '').toLowerCase().includes(q))) return false;
      }
      return true;
    });
    if (filter.sort === 'most') {
      return [...list].sort((a, b) => b.reports.length - a.reports.length || b.latest - a.latest);
    }
    if (filter.sort === 'oldest') return [...list].sort((a, b) => a.latest - b.latest);
    return list; // groupReports already sorts newest first
  }, [groups, filter]);

  const set = (patch) => {
    setFilter((f) => ({ ...f, ...patch }));
    setShown(PAGE);
  };
  const filtering = filter.q.trim() || filter.club !== 'all' || filter.reason !== 'all';

  return (
    <section className="detail-section">
      <h2>Reported Messages</h2>
      <p className="page-subtitle">
        Club chat messages members have reported, with the conversation around each one. Remove the message, warn
        or mute the person (they see the reason), or dismiss it if nothing's wrong. Every choice is logged in the
        Audit Trail.
      </p>
      {error && <p className="form-error">{error}</p>}
      {groups.length === 0 && <p className="empty-state">No open reports.</p>}
      {groups.length > 0 && (
        <div className="event-filters" role="group" aria-label="Filter reports">
          <label className="event-filter-search">
            <span className="sr-only">Search reports</span>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search message, sender or reporter"
              value={filter.q}
              onChange={(e) => set({ q: e.target.value })}
            />
          </label>
          <ClubPicker clubs={clubs} value={filter.club} onChange={(club) => set({ club })} />
          <label>
            <span className="sr-only">Reason</span>
            <select value={filter.reason} onChange={(e) => set({ reason: e.target.value })}>
              <option value="all">All reasons</option>
              {reasons.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Sort</span>
            <select value={filter.sort} onChange={(e) => set({ sort: e.target.value })}>
              <option value="most">Most reported</option>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
            </select>
          </label>
          {filtering && (
            <button type="button" className="link-button event-filter-clear" onClick={() => set({ q: '', club: 'all', reason: 'all' })}>
              <X size={14} aria-hidden="true" /> Clear
            </button>
          )}
        </div>
      )}
      {groups.length > 0 && (
        <p className="filter-count">
          {visible.length === groups.length
            ? `${groups.length} reported message${groups.length === 1 ? '' : 's'}`
            : `Showing ${visible.length} of ${groups.length} reported messages`}
        </p>
      )}
      {groups.length > 0 && visible.length === 0 && <p className="empty-state">No reports match these filters.</p>}
      {visible.slice(0, shown).map((g) => (
        <ReportGroupCard key={g.key} group={g} actor={actor} onError={setError} />
      ))}
      {visible.length > shown && (
        <div className="report-more">
          <button type="button" className="secondary" onClick={() => setShown((n) => n + PAGE)}>
            Show more ({visible.length - shown} left)
          </button>
        </div>
      )}
    </section>
  );
}
