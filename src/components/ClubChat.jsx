import { useEffect, useRef, useState } from 'react';
import { BarChart3, Megaphone, CheckCircle2, Plus, X, Lock } from 'lucide-react';
import {
  listenToClubMessages,
  sendClubMessage,
  toggleReaction,
  myReaction,
  summarizeReactions,
  createPoll,
  votePoll,
  addPollOption,
  closePoll,
  REACTIONS,
  POLL_MAX_OPTIONS
} from '../services/messaging';
import { reportMessage, REPORT_REASONS } from '../services/reports';
import { listenToMyMutes, activeMute, untilText } from '../services/moderation';

// Club chat - rendered only for approved members (see ClubDetail.jsx). Besides plain
// messages it shows:
//  - Reactions: hover a message (double-tap on phones) for the reaction bar; reactions
//    show as pills under the message with counts. Click a pill to add/remove yours, hover
//    it (or press and hold) to see who reacted.
//  - Announcement cards, posted automatically when an officer posts an announcement.
//  - Polls: the poll button next to the message box; tap an option to vote.
//  - Report: the last bubble in the reaction bar (scroll the bar to reach it).
//  - Moderation: messages Staff removed show "Message removed by Staff", and a muted
//    member sees why and until when instead of the message box (services/moderation.js).
// clubName is only used to label reports for Staff (Issue #60).
const LONG_PRESS_MS = 450;

// Calls onLongPress after a press-and-hold on touch screens (mouse users hover instead).
function useLongPress(onLongPress) {
  const timer = useRef(null);
  const clear = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    onTouchStart: (e) => {
      clear();
      timer.current = setTimeout(() => {
        timer.current = null;
        onLongPress(e);
      }, LONG_PRESS_MS);
    },
    onTouchEnd: clear,
    onTouchMove: clear,
    onTouchCancel: clear,
    onContextMenu: (e) => {
      // Stops the phone's own long-press menu (copy/share) from covering the reaction bar.
      if (e.nativeEvent?.pointerType !== 'mouse') e.preventDefault();
    }
  };
}

const DOUBLE_TAP_MS = 300;

// Double-tap a message to open the reaction bar on phones (like iMessage). Taps on buttons,
// links or inputs inside the message don't count, so voting in a poll still works. Holding
// a message keeps the phone's normal text selection, so people can still copy.
function useDoubleTap(onDoubleTap) {
  const last = useRef(0);
  return (e) => {
    if (e.target.closest('button, a, input, textarea, label')) return;
    const now = Date.now();
    if (now - last.current < DOUBLE_TAP_MS) {
      last.current = 0;
      e.preventDefault(); // stops the second tap from zooming or selecting text
      onDoubleTap(e);
    } else {
      last.current = now;
    }
  };
}

function whoText(names) {
  if (names.length <= 3) return names.length === 2 ? names.join(' and ') : names.join(', ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`;
}

// The bar keeps the width of the six emojis and scrolls sideways; a "Report" bubble sits at
// the end when this message can be reported. Muted members only get the Report bubble.
function ReactionBar({ message, me, onReact, open, onReport, canReact = true }) {
  const mine = myReaction(message, me.uid);
  // "more" = there's something past the right edge, so the edge fades as a hint to scroll.
  const [more, setMore] = useState(false);
  const scrollRef = useRef(null);
  const check = () => {
    const el = scrollRef.current;
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  };
  useEffect(check, [onReport, canReact]);
  if (!canReact && !onReport) return null;
  return (
    <div className={`rx-bar${open ? ' open' : ''}`} role="toolbar" aria-label="React to this message">
      <div className={`rx-bar-scroll${more ? ' more' : ''}`} ref={scrollRef} onScroll={check}>
      {canReact && REACTIONS.map((r) => (
        <button
          key={r.key}
          type="button"
          className={`rx-bar-btn${mine === r.key ? ' mine' : ''}`}
          onClick={() => onReact(message, r.key)}
          aria-label={r.label}
          aria-pressed={mine === r.key}
          title={r.label}
        >
          {r.emoji}
        </button>
      ))}
      {onReport && (
        <button type="button" className="rx-bar-report" onClick={() => onReport(message)}>
          Report
        </button>
      )}
      </div>
    </div>
  );
}

function ReactionPill({ r, onToggle }) {
  const [showWho, setShowWho] = useState(false);
  const press = useLongPress(() => setShowWho(true));
  useEffect(() => {
    if (!showWho) return undefined;
    const t = setTimeout(() => setShowWho(false), 2500);
    return () => clearTimeout(t);
  }, [showWho]);
  return (
    <span className={`rx-pill-wrap${showWho ? ' show-who' : ''}`}>
      <button
        type="button"
        className={`rx-pill${r.mine ? ' mine' : ''}`}
        onClick={onToggle}
        aria-pressed={r.mine}
        aria-label={`${r.emoji} ${r.count}: ${whoText(r.names)}`}
        {...press}
      >
        <span className="rx-pill-emoji">{r.emoji}</span>
        <span className="rx-pill-count">{r.count}</span>
      </button>
      <span className="rx-who" role="tooltip">
        {r.emoji} {whoText(r.names)}
      </span>
    </span>
  );
}

function ReactionPills({ message, me, onReact }) {
  const list = summarizeReactions(message, me.uid);
  if (!list.length) return null;
  return (
    <div className="rx-pills">
      {list.map((r) => (
        <ReactionPill key={r.key} r={r} onToggle={() => onReact(message, r.key)} />
      ))}
    </div>
  );
}

function AnnouncementCard({ message }) {
  return (
    <div className="chat-announcement">
      <div className="chat-announcement-head">
        <Megaphone size={16} aria-hidden="true" />
        Announcement · {message.authorName}
        {message.authorRole ? `, ${message.authorRole}` : ''}
      </div>
      <div className="chat-announcement-title">{message.title}</div>
      <p className="chat-announcement-body">{message.text}</p>
    </div>
  );
}

function PollCard({ clubId, message, me, isOfficer, onError }) {
  const { poll } = message;
  const votes = message.votes || {};
  const [adding, setAdding] = useState(false);
  const [newOption, setNewOption] = useState('');
  const total = Object.keys(votes).length;
  const myVote = votes[me.uid]?.o;
  const closed = !!poll.closed;
  const canClose = !closed && (message.authorId === me.uid || isOfficer);
  const canAdd = !closed && poll.allowAdd && poll.options.length < POLL_MAX_OPTIONS + 6;

  async function run(fn) {
    try {
      await fn();
    } catch (err) {
      onError(err.message);
    }
  }

  return (
    <div className={`chat-poll${closed ? ' closed' : ''}`}>
      <div className="chat-poll-head">
        <BarChart3 size={15} aria-hidden="true" />
        Poll · {total} {total === 1 ? 'vote' : 'votes'}
        {closed && (
          <span className="chat-poll-closed">
            <Lock size={12} aria-hidden="true" /> Closed
          </span>
        )}
      </div>
      <div className="chat-poll-question">{poll.question}</div>
      <div className="chat-poll-options">
        {poll.options.map((o) => {
          const voters = Object.entries(votes).filter(([, v]) => v.o === o.id);
          const count = voters.length;
          const pct = total ? Math.round((count / total) * 100) : 0;
          const mine = myVote === o.id;
          const initials = voters
            .sort(([a], [b]) => (a === me.uid ? -1 : b === me.uid ? 1 : 0))
            .map(([, v]) => (v.n || '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase());
          return (
            <button
              key={o.id}
              type="button"
              className={`chat-poll-option${mine ? ' mine' : ''}`}
              disabled={closed}
              onClick={() => run(() => votePoll(clubId, message, me, o.id))}
              aria-pressed={mine}
              aria-label={`${o.text}: ${count} ${count === 1 ? 'vote' : 'votes'}${mine ? ', your vote' : ''}`}
            >
              <span className="chat-poll-fill" style={{ width: `${pct}%` }} />
              <span className="chat-poll-label">
                {mine && <CheckCircle2 size={16} aria-hidden="true" className="chat-poll-check" />}
                {o.text}
              </span>
              <span className="chat-poll-right">
                {initials.length > 0 && (
                  <span className="chat-poll-avatars" aria-hidden="true">
                    {initials.slice(0, 2).map((t, i) => (
                      <i key={i}>{t}</i>
                    ))}
                    {initials.length > 2 && <i>+{initials.length - 2}</i>}
                  </span>
                )}
                <b>{count}</b>
              </span>
            </button>
          );
        })}
        {canAdd &&
          (adding ? (
            <form
              className="chat-poll-add-form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await addPollOption(clubId, message, me, newOption);
                  setNewOption('');
                  setAdding(false);
                });
              }}
            >
              <input
                value={newOption}
                onChange={(e) => setNewOption(e.target.value)}
                placeholder="New option"
                maxLength={80}
                autoFocus
                aria-label="New poll option"
              />
              <button type="submit" disabled={!newOption.trim()}>
                Add
              </button>
              <button type="button" className="secondary" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button type="button" className="chat-poll-option chat-poll-add" onClick={() => setAdding(true)}>
              <span className="chat-poll-label">
                <Plus size={15} aria-hidden="true" /> Add option
              </span>
            </button>
          ))}
      </div>
      <div className="chat-poll-foot">
        <span>
          {closed
            ? 'Voting is closed.'
            : myVote
              ? `You voted ${poll.options.find((o) => o.id === myVote)?.text || ''} · tap another option to change`
              : 'Tap an option to vote.'}
        </span>
        {canClose && (
          <button type="button" className="link-button" onClick={() => run(() => closePoll(clubId, message))}>
            Close poll
          </button>
        )}
      </div>
    </div>
  );
}

function PollComposer({ onCreate, onCancel }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [allowAdd, setAllowAdd] = useState(true);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      await onCreate({ question, options, allowAdd });
    } catch (error) {
      setErr(error.message);
      setSaving(false);
    }
  }

  return (
    <form className="chat-poll-composer" onSubmit={submit}>
      <div className="chat-poll-composer-head">
        <strong>New poll</strong>
        <button type="button" className="link-button" onClick={onCancel} aria-label="Cancel poll">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question" maxLength={200} aria-label="Poll question" autoFocus />
      {options.map((o, i) => (
        <div key={i} className="chat-poll-composer-row">
          <input
            value={o}
            onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
            placeholder={`Option ${i + 1}`}
            maxLength={80}
            aria-label={`Option ${i + 1}`}
          />
          {options.length > 2 && (
            <button type="button" className="link-button" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label={`Remove option ${i + 1}`}>
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
      {options.length < POLL_MAX_OPTIONS && (
        <button type="button" className="secondary chat-poll-composer-more" onClick={() => setOptions([...options, ''])}>
          <Plus size={14} aria-hidden="true" /> Add another option
        </button>
      )}
      <label className="chat-poll-composer-check">
        <input type="checkbox" checked={allowAdd} onChange={(e) => setAllowAdd(e.target.checked)} />
        Let members add their own options
      </label>
      {err && <p className="form-error">{err}</p>}
      <div className="form-actions">
        <button type="submit" disabled={saving}>
          {saving ? 'Posting...' : 'Post poll'}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ChatRow({ m, me, children, onReact, openBarId, setOpenBarId, onReport, canReact }) {
  const doubleTap = useDoubleTap(() => setOpenBarId(m.id));
  const mine = m.authorId === me.uid && m.type !== 'announcement';
  if (m.removed) {
    return (
      <div className={`club-chat-row${mine ? ' mine' : ''}`}>
        <div className="club-chat-message club-chat-removed">
          <span className="club-chat-author">{m.authorName}</span>
          <p className="club-chat-text">Message removed by Staff</p>
        </div>
      </div>
    );
  }
  return (
    <div
      className={`club-chat-row${mine ? ' mine' : ''}${m.type === 'announcement' ? ' wide' : ''}${m.type === 'poll' ? ' poll' : ''}`}
      tabIndex={-1}
    >
      <div className="club-chat-hover" onTouchEnd={doubleTap}>
        <ReactionBar
          message={m}
          me={me}
          open={openBarId === m.id}
          canReact={canReact}
          onReact={(msg, key) => {
            setOpenBarId(null);
            onReact(msg, key);
          }}
          onReport={
            onReport &&
            ((msg) => {
              setOpenBarId(null);
              onReport(msg);
            })
          }
        />
        {children}
      </div>
      <ReactionPills message={m} me={me} onReact={onReact} />
    </div>
  );
}

export default function ClubChat({ clubId, clubName, uid, name, isOfficer }) {
  const me = { uid, name };
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [composingPoll, setComposingPoll] = useState(false);
  const [openBarId, setOpenBarId] = useState(null); // phones: the message whose bar is open
  const listRef = useRef(null);
  const lastCount = useRef(0);
  // Report UI: which message's form is open, the chosen reason, and which
  // messages this session has already reported (shown as "Reported").
  const [reportingId, setReportingId] = useState(null);
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [reportedIds, setReportedIds] = useState(new Set());
  const [reportNotice, setReportNotice] = useState('');
  // Staff mutes (services/moderation.js): while one applies to this club the member can
  // read but not send, react or vote. Re-checked every minute so it lifts on its own.
  const [mutes, setMutes] = useState(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => (uid ? listenToMyMutes(uid, setMutes) : undefined), [uid]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  const mute = activeMute(mutes, clubId, now);

  useEffect(() => {
    const unsub = listenToClubMessages(
      clubId,
      (items) => {
        setMessages(items);
        setLoading(false);
      },
      () => {
        setError('Chat is unavailable right now.');
        setLoading(false);
      }
    );
    return unsub;
  }, [clubId]);

  // Jump to the bottom only when a NEW message arrives - not when someone reacts or votes.
  useEffect(() => {
    if (messages.length > lastCount.current && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
    lastCount.current = messages.length;
  }, [messages]);

  // Tapping anywhere else closes an open reaction bar (phones).
  useEffect(() => {
    if (!openBarId) return undefined;
    const close = (e) => {
      if (!e.target.closest('.rx-bar')) setOpenBarId(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [openBarId]);

  async function handleSend(e) {
    e.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await sendClubMessage(clubId, { uid, name, text: draft });
      setDraft('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function handleReact(message, key) {
    try {
      await toggleReaction(clubId, message, me, key);
    } catch (err) {
      setReportNotice(err.message);
    }
  }

  async function handleReport(message) {
    setReportNotice('');
    try {
      await reportMessage({ clubId, clubName, message, reporter: { uid, name }, reason });
      setReportedIds((prev) => new Set(prev).add(message.id));
      setReportNotice('Thanks - Staff will review this message.');
    } catch (err) {
      setReportNotice(err.message);
    } finally {
      setReportingId(null);
      setReason(REPORT_REASONS[0]);
    }
  }

  // Who can report what: not your own messages, not announcement cards, and not twice.
  const canReport = (m) => m.authorId !== uid && m.type !== 'announcement' && !reportedIds.has(m.id);

  // Under a message: the report form once "Report" is picked in the reaction bar, or a
  // small "Reported" label after it's sent.
  function reportControls(m) {
    if (m.authorId === uid || m.type === 'announcement') return null;
    if (reportedIds.has(m.id)) return <span className="club-chat-reported">Reported</span>;
    if (reportingId === m.id) {
      return (
        <div className="club-chat-report-form">
          <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for report">
            {REPORT_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => handleReport(m)}>
            Submit report
          </button>
          <button type="button" className="secondary" onClick={() => setReportingId(null)}>
            Cancel
          </button>
        </div>
      );
    }
    return null;
  }

  return (
    <div className="club-chat">
      <div className="club-chat-messages" ref={listRef}>
        {loading && <p className="empty-state">Loading chat...</p>}
        {error && <p className="form-error">{error}</p>}
        {!loading && !error && messages.length === 0 && <p className="empty-state">No messages yet - say hello.</p>}
        {messages.map((m) => (
          <ChatRow
            key={m.id}
            m={m}
            me={me}
            onReact={handleReact}
            openBarId={openBarId}
            setOpenBarId={setOpenBarId}
            canReact={!mute}
            onReport={canReport(m) ? (msg) => setReportingId(msg.id) : null}
          >
            {m.type === 'announcement' ? (
              <AnnouncementCard message={m} />
            ) : m.type === 'poll' && m.poll ? (
              <>
                <span className="club-chat-author">{m.authorName}</span>
                <PollCard clubId={clubId} message={m} me={me} isOfficer={isOfficer} onError={setReportNotice} />
                {reportControls(m)}
              </>
            ) : (
              <div className={`club-chat-message${m.authorId === uid ? ' mine' : ''}`}>
                <span className="club-chat-author">{m.authorName}</span>
                <p className="club-chat-text">{m.text}</p>
                {reportControls(m)}
              </div>
            )}
          </ChatRow>
        ))}
      </div>
      {reportNotice && (
        <p className="club-chat-notice" role="status">
          {reportNotice}
        </p>
      )}
      {mute ? (
        <div className="club-chat-muted" role="status">
          <strong>You're muted in this chat until {untilText(mute)}.</strong>
          <span>Reason: {mute.reason}</span>
          <span>You can still read messages. Questions? Contact the Office of Student Activities.</span>
        </div>
      ) : composingPoll ? (
        <PollComposer
          onCancel={() => setComposingPoll(false)}
          onCreate={async (poll) => {
            await createPoll(clubId, me, poll);
            setComposingPoll(false);
          }}
        />
      ) : (
        <form className="club-chat-form" onSubmit={handleSend}>
          <button
            type="button"
            className="secondary club-chat-poll-btn"
            onClick={() => setComposingPoll(true)}
            aria-label="Create a poll"
            title="Create a poll"
          >
            <BarChart3 size={18} aria-hidden="true" />
          </button>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message the club..."
            maxLength={1000}
            aria-label="Message the club"
          />
          <button type="submit" disabled={sending || !draft.trim()}>
            Send
          </button>
        </form>
      )}
    </div>
  );
}
