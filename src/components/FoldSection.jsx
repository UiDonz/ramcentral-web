import { ChevronDown } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';

// A card section whose body folds away when you tap its title. Open/closed is
// saved to the signed-in user's account (settings.foldState), so a folded section
// stays folded on every device they use.
export default function FoldSection({ id, title, className = '', defaultOpen = true, children }) {
  const { settings, updateSettings } = useSettings();
  const saved = settings.foldState?.[id];
  const open = saved === undefined ? defaultOpen : saved;
  function toggle() {
    updateSettings({ foldState: { ...(settings.foldState || {}), [id]: !open } });
  }
  return (
    <section className={`detail-section fold-section${open ? ' open' : ''}${className ? ` ${className}` : ''}`}>
      <h2 className="fold-title">
        <button type="button" className="fold-toggle" aria-expanded={open} onClick={toggle}>
          <span className="fold-label">{title}</span>
          <ChevronDown size={20} aria-hidden="true" className="fold-chevron" />
        </button>
      </h2>
      {open && <div className="fold-body">{children}</div>}
    </section>
  );
}
