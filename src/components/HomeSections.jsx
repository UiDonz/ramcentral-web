import { useEffect, useState } from 'react';
import { GripVertical, ChevronUp, ChevronDown } from 'lucide-react';

// The Clubs page sections (Your clubs, Waiting for approval, Recommended, Club calendar),
// each with a divider line and a drag handle. Drag a section by its handle to move it;
// the new order is saved to the user's settings (settings.homeLayout). Phones can't drag
// reliably, so the up/down buttons do the same thing there (and for keyboard users).
// sections: { key: { title, body } } - a section whose body is empty is skipped but keeps
// its place in the order, so it comes back where it was once it has something to show.
export default function HomeSections({ order, sections, onReorder }) {
  const [dragKey, setDragKey] = useState(null);
  const [drop, setDrop] = useState(null); // { key, after } - where the gold line shows

  // While dragging, scroll the page when the pointer nears the top or bottom edge, so a
  // section can be dragged past what's on screen (e.g. the calendar up to the top).
  useEffect(() => {
    if (!dragKey) return undefined;
    let speed = 0;
    let raf = 0;
    const tick = () => {
      if (speed) window.scrollBy(0, speed);
      raf = requestAnimationFrame(tick);
    };
    const onOver = (e) => {
      const edge = 90;
      if (e.clientY < edge) speed = -Math.ceil((edge - e.clientY) / 6);
      else if (e.clientY > window.innerHeight - edge) speed = Math.ceil((e.clientY - (window.innerHeight - edge)) / 6);
      else speed = 0;
    };
    window.addEventListener('dragover', onOver);
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('dragover', onOver);
      cancelAnimationFrame(raf);
    };
  }, [dragKey]);

  const shown = order.filter((k) => sections[k] && sections[k].body);

  function move(key, toKey, after) {
    const next = order.filter((k) => k !== key);
    let i = next.indexOf(toKey);
    if (i < 0) return;
    if (after) i += 1;
    next.splice(i, 0, key);
    if (next.join() !== order.join()) onReorder(next);
  }

  function step(key, dir) {
    const i = shown.indexOf(key);
    const j = i + dir;
    if (j < 0 || j >= shown.length) return;
    move(key, shown[j], dir > 0);
  }

  function endDrag() {
    setDragKey(null);
    setDrop(null);
  }

  return (
    <div className="home-sections">
      {shown.map((key, i) => {
        const { title, body } = sections[key];
        const lineBefore = drop && drop.key === key && !drop.after && dragKey !== key;
        const lineAfter = drop && drop.key === key && drop.after && dragKey !== key;
        return (
          <section
            key={key}
            className={`home-section${dragKey === key ? ' dragging' : ''}${lineBefore ? ' drop-before' : ''}${lineAfter ? ' drop-after' : ''}`}
            onDragOver={(e) => {
              if (!dragKey) return;
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              const after = e.clientY > r.top + r.height / 2;
              if (!drop || drop.key !== key || drop.after !== after) setDrop({ key, after });
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragKey && drop) move(dragKey, drop.key, drop.after);
              endDrag();
            }}
          >
            <div className="home-section-head">
              <button
                type="button"
                className="drag-handle"
                aria-label={`Drag to move ${title}`}
                title="Drag to move this section"
                draggable
                onDragStart={(e) => {
                  setDragKey(key);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', key);
                  // Show the whole section under the pointer, not just the small handle.
                  const sec = e.currentTarget.closest('.home-section');
                  if (sec) e.dataTransfer.setDragImage(sec, 24, 24);
                }}
                onDragEnd={endDrag}
              >
                <GripVertical size={18} aria-hidden="true" />
              </button>
              <h2>{title}</h2>
              <div className="home-section-move">
                <button type="button" className="link-button" onClick={() => step(key, -1)} disabled={i === 0} aria-label={`Move ${title} up`}>
                  <ChevronUp size={18} aria-hidden="true" />
                </button>
                <button type="button" className="link-button" onClick={() => step(key, 1)} disabled={i === shown.length - 1} aria-label={`Move ${title} down`}>
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            {body}
          </section>
        );
      })}
    </div>
  );
}
