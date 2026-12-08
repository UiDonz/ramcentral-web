import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { listenToMyModeration, acknowledgeNotice, untilText } from '../services/moderation';

// Shows a member any Staff action on their chat messages they haven't seen yet (a removed
// message, a warning or a mute), one at a time, until they tap "I understand".
const TITLES = {
  removed: 'Staff removed one of your messages',
  warning: 'You received a warning from Staff',
  mute: "You've been muted in club chat"
};

export default function ModerationNotice() {
  const { currentUser } = useAuth();
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => (currentUser ? listenToMyModeration(currentUser.uid, setItems) : undefined), [currentUser]);
  const n = items.find((i) => !i.acknowledgedAt);
  if (!n) return null;

  async function ok() {
    setBusy(true);
    try {
      await acknowledgeNotice(n.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mod-notice-backdrop" role="dialog" aria-modal="true" aria-labelledby="mod-notice-title">
      <div className="mod-notice">
        <ShieldAlert size={28} aria-hidden="true" className="mod-notice-icon" />
        <h2 id="mod-notice-title">{TITLES[n.type] || 'A note from Staff'}</h2>
        <p>
          {n.type === 'mute'
            ? `You can read ${n.scope === 'all' ? 'every club chat' : `the ${n.clubName || 'club'} chat`} but can't send messages, react or vote until ${untilText(n)}.`
            : `This is about your message in ${n.clubName || 'a club chat'}.`}
        </p>
        {n.messageText && <blockquote>{n.messageText}</blockquote>}
        <p>
          <strong>Reason:</strong> {n.reason}
        </p>
        <p className="mod-notice-help">Questions? Contact the Office of Student Activities.</p>
        <button type="button" onClick={ok} disabled={busy}>
          I understand
        </button>
      </div>
    </div>
  );
}
