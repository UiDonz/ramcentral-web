import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { QrCode, Maximize2, RefreshCw, Lock, Download, X } from 'lucide-react';
import {
  listenToCheckin,
  listenToAttendees,
  openCheckin,
  closeCheckin,
  checkinUrl,
  checkinWindow,
  attendanceCsv,
  eventTimeMs,
  CHECKIN_OPENS_BEFORE_MIN,
  CHECKIN_CLOSES_AFTER_H
} from '../services/events';

const timeOf = (t) => (t ? new Date(eventTimeMs(t)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

// Officers' check-in panel for one event (club page > Events): the QR code to show at the
// door, a live list of who checked in / who RSVP'd but isn't here / walk-ins, and a
// spreadsheet download of the attendance.
export default function CheckInPanel({ event, onClose }) {
  const [checkin, setCheckin] = useState(undefined); // undefined = loading, null = never opened
  const [attendees, setAttendees] = useState([]);
  const [qr, setQr] = useState('');
  const [fullScreen, setFullScreen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => listenToCheckin(event.id, setCheckin), [event.id]);
  useEffect(() => listenToAttendees(event.id, setAttendees, () => setAttendees([])), [event.id]);

  const open = checkin && checkin.code && !checkin.closed;
  const url = open ? checkinUrl(event.id, checkin.code) : '';
  useEffect(() => {
    if (!url) {
      setQr('');
      return;
    }
    QRCode.toDataURL(url, { margin: 1, width: 640, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, [url]);

  const { opens, closes } = checkinWindow(event);
  const now = Date.now();
  const windowNote =
    now < opens
      ? `Scanning works from ${new Date(opens).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`
      : now > closes
        ? 'The check-in window for this event has ended.'
        : `Scanning works until ${new Date(closes).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`;

  const groups = useMemo(() => {
    const checkedIn = attendees.filter((a) => a.checkedIn).sort((a, b) => eventTimeMs(b.checkedInAt) - eventTimeMs(a.checkedInAt));
    const notHere = attendees.filter((a) => a.status === 'going' && !a.checkedIn);
    const walkIns = attendees.filter((a) => a.status === 'walkin');
    return { checkedIn, notHere, walkIns };
  }, [attendees]);

  async function run(fn) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    const blob = new Blob([attendanceCsv(event, attendees)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(event.title || 'event').replace(/[^\w-]+/g, '_')}_attendance.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="checkin-panel">
      <div className="checkin-head">
        <strong>
          <QrCode size={17} aria-hidden="true" /> Check-in
        </strong>
        <button type="button" className="link-button" onClick={onClose} aria-label="Close check-in panel">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {checkin === undefined ? (
        <p className="pw-sub">Loading...</p>
      ) : open ? (
        <div className="checkin-qr-block">
          {qr && <img className="checkin-qr" src={qr} alt="Check-in QR code for this event" />}
          <p className="pw-sub">
            Members scan this with their phone camera to check in. {windowNote}
          </p>
          <div className="form-actions">
            <button type="button" onClick={() => setFullScreen(true)} disabled={!qr}>
              <Maximize2 size={15} aria-hidden="true" /> Show full screen
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => run(() => openCheckin(event.id))} title="Old QR codes stop working">
              <RefreshCw size={15} aria-hidden="true" /> New code
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => run(() => closeCheckin(event.id))}>
              <Lock size={15} aria-hidden="true" /> Close check-in
            </button>
          </div>
        </div>
      ) : now > closes ? (
        <p className="pw-sub">The check-in window for this event has ended. Here&apos;s who came.</p>
      ) : (
        <div className="checkin-qr-block">
          <p className="pw-sub">
            {checkin?.closed ? 'Check-in is closed. ' : ''}
            Open check-in to get a QR code for the door. It works from {CHECKIN_OPENS_BEFORE_MIN} minutes before the event until{' '}
            {CHECKIN_CLOSES_AFTER_H} hours after it starts.
          </p>
          <div className="form-actions">
            <button type="button" disabled={busy} onClick={() => run(() => openCheckin(event.id))}>
              <QrCode size={15} aria-hidden="true" /> {checkin?.closed ? 'Reopen check-in' : 'Open check-in'}
            </button>
          </div>
        </div>
      )}
      {error && <p className="form-error">{error}</p>}

      <div className="checkin-lists">
        <div>
          <div className="checkin-list-head">Checked in ({groups.checkedIn.length})</div>
          {groups.checkedIn.length === 0 ? (
            <p className="pw-sub">No one yet.</p>
          ) : (
            <ul>
              {groups.checkedIn.map((a) => (
                <li key={a.uid}>
                  <span>{a.name}</span>
                  <span className="pw-sub">
                    {a.status === 'walkin' ? 'walk-in · ' : ''}
                    {timeOf(a.checkedInAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="checkin-list-head">RSVP&apos;d, not here yet ({groups.notHere.length})</div>
          {groups.notHere.length === 0 ? (
            <p className="pw-sub">Everyone who RSVP&apos;d is here.</p>
          ) : (
            <ul>
              {groups.notHere.map((a) => (
                <li key={a.uid}>{a.name}</li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="checkin-list-head">Walk-ins ({groups.walkIns.length})</div>
          {groups.walkIns.length === 0 ? (
            <p className="pw-sub">None.</p>
          ) : (
            <ul>
              {groups.walkIns.map((a) => (
                <li key={a.uid}>{a.name}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="form-actions">
        <button type="button" className="secondary" onClick={download} disabled={attendees.length === 0}>
          <Download size={15} aria-hidden="true" /> Download attendance
        </button>
      </div>

      {fullScreen && qr && createPortal(
        <div className="checkin-fullscreen" role="dialog" aria-label="Check-in QR code" onClick={() => setFullScreen(false)}>
          <div className="checkin-fullscreen-inner" onClick={(e) => e.stopPropagation()}>
            <h2>{event.title}</h2>
            <p>Scan to check in</p>
            <img src={qr} alt="Check-in QR code" />
            <div className="checkin-fullscreen-count">{groups.checkedIn.length} checked in</div>
            <button type="button" className="secondary" onClick={() => setFullScreen(false)}>
              Done
            </button>
          </div>
        </div>,
        // Rendered straight into <body> so it covers the whole screen, navbar included,
        // instead of being trapped inside the event card.
        document.body
      )}
    </div>
  );
}
