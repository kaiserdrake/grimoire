'use client';

// The skills an empty slot can take (those the data note lists), in a dropdown at
// the slot. It is a popover in the top layer, so neither the tree's frame nor a
// modal clips it, while it stays where it is in the DOM (a modal's focus trap and
// Escape keep working).
//   anchor()      the slot's node element
//   opener()      the "+" that opened it, which also closes it
//   noteState     'none' | 'missing' | 'loading' | 'error' | 'ok'
//   onPick(name)
//   onClose(focus) focus is true when the keyboard closed it
//   onOpenNote, onCreateNote, onEditSkills   absent where they can't be offered

import { useEffect, useLayoutEffect, useRef } from 'react';
import { FiEdit2, FiExternalLink, FiFilePlus } from 'react-icons/fi';
import ModList from '@/components/builds/ModList';

const GAP = 6;
const EDGE = 8;
const MAX_HEIGHT = 360;

const items = (menu) => [...menu.querySelectorAll('[role^="menuitem"]')];

const EXAMPLE = '- Frost Bolt (max 5): Cold damage +5%';

export default function SlotPicker({
  anchor, opener, choices, stats, noteState, noteTitle, onPick, onClose, onOpenNote, onCreateNote, onEditSkills, creating,
}) {
  const ref = useRef(null);
  const latest = useRef();
  latest.current = { anchor, opener, onClose };

  // Under the slot, or above it when there is more room there; always on screen.
  const place = () => {
    const menu = ref.current;
    const node = latest.current.anchor();
    if (!menu || !node) return;
    const box = node.getBoundingClientRect();
    // A sphere's label hangs below its node.
    const bottom = Math.max(box.bottom, node.querySelector('.build-orb-label')?.getBoundingClientRect().bottom ?? 0);
    const scrolled = menu.scrollTop;
    menu.style.maxHeight = 'none';
    const natural = menu.offsetHeight;
    const below = window.innerHeight - bottom - GAP - EDGE;
    const above = box.top - GAP - EDGE;
    const down = below >= Math.min(natural, 200) || below >= above;
    const height = Math.min(natural, MAX_HEIGHT, Math.max(120, down ? below : above));
    const top = down ? bottom + GAP : box.top - GAP - height;
    const left = box.left + box.width / 2 - menu.offsetWidth / 2;
    menu.style.maxHeight = `${height}px`;
    menu.style.top = `${Math.max(EDGE, Math.min(window.innerHeight - height - EDGE, top))}px`;
    menu.style.left = `${Math.max(EDGE, Math.min(document.documentElement.clientWidth - menu.offsetWidth - EDGE, left))}px`;
    menu.scrollTop = scrolled;
  };

  useLayoutEffect(() => { ref.current.showPopover?.(); }, []);
  // After every render: the choices may arrive late.
  useLayoutEffect(place);
  useEffect(() => {
    const outside = (e) => {
      // The button that opened it closes it itself.
      if (!ref.current.contains(e.target) && !latest.current.opener()?.contains(e.target)) latest.current.onClose(false);
    };
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      document.removeEventListener('pointerdown', outside, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Start on the first entry, also once the choices have loaded.
  useEffect(() => {
    const menu = ref.current;
    const all = items(menu);
    if (all.includes(document.activeElement)) return;
    (all[0] ?? menu).focus({ preventScroll: true });
  }, [choices.length, noteState, creating]);

  const onKeyDown = (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation(); // not also the modal around it
      onClose(true);
      return;
    }
    const all = items(ref.current);
    const at = all.indexOf(document.activeElement);
    const to = { ArrowDown: (at + 1) % all.length, ArrowUp: at <= 0 ? all.length - 1 : at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined || !all.length) return;
    e.preventDefault();
    all[to].focus();
  };

  return (
    <div ref={ref} popover="manual" className="build-slot-menu" role="menu" aria-label="Skill for this slot"
      tabIndex={-1} onKeyDown={onKeyDown}>
      {choices.map((choice) => (
        <button type="button" key={choice.name} role="menuitem" tabIndex={-1}
          className="build-slot-option" title={choice.notes || undefined} onClick={() => onPick(choice.name)}>
          <span className="build-item-name">{choice.name}</span>
          <span className="build-muted tabular-nums">max {choice.max}</span>
          <ModList mods={choice.mods} stats={stats} />
        </button>
      ))}
      {noteState === 'loading' && <p className="build-slot-help">Loading the build data note…</p>}
      {noteState === 'error' && <p className="build-slot-help">Could not load the build data note.</p>}
      {(noteState === 'none' || noteState === 'missing') && (
        <p className="build-slot-help">
          {noteState === 'none' ? 'This build has no data note.' : 'The build data note is missing or was deleted.'}
          {' '}Slots pick from the skills listed under “# Skills” in it, one per line: <code>{EXAMPLE}</code>
        </p>
      )}
      {noteState === 'ok' && choices.length === 0 && (
        <p className="build-slot-help">
          “{noteTitle}” lists no skills. Add them under a “# Skills” heading, one per line: <code>{EXAMPLE}</code>
        </p>
      )}
      {(noteState === 'none' || noteState === 'missing') && onCreateNote && (
        // Not disabled while busy: that would drop the focus out of the menu.
        <button type="button" role="menuitem" tabIndex={-1} className="build-slot-option" aria-disabled={creating}
          onClick={() => { if (!creating) onCreateNote(); }}>
          <FiFilePlus size={13} aria-hidden="true" />{creating ? 'Creating…' : 'Create build data note'}
        </button>
      )}
      {noteState === 'ok' && onEditSkills && (
        <button type="button" role="menuitem" tabIndex={-1} className="build-slot-option" aria-haspopup="dialog"
          onClick={onEditSkills}>
          <FiEdit2 size={13} aria-hidden="true" />Edit skills…
        </button>
      )}
      {noteState === 'ok' && choices.length === 0 && onOpenNote && (
        <button type="button" role="menuitem" tabIndex={-1} className="build-slot-option" onClick={onOpenNote}>
          <FiExternalLink size={13} aria-hidden="true" />Open note
        </button>
      )}
    </div>
  );
}
