'use client';

// The skills an empty slot can take (those the data note lists), searchable, at
// the slot (see CatalogPicker).
//   anchor()      the slot's node element
//   opener()      the "+" that opened it, which also closes it
//   noteState     'none' | 'missing' | 'loading' | 'error' | 'ok'
//   onPick(name)
//   onClose(focus) focus is true when it should go back to the opener
//   onOpenNote, onCreateNote, onEditSkills, onCreateSkill(name, group)
//                 absent where they can't be offered
//   onHelp        the note's format, offered while there are no skills to pick

import { FiEdit2, FiExternalLink, FiFilePlus, FiHelpCircle } from 'react-icons/fi';
import CatalogPicker from '@/components/builds/CatalogPicker';

const EXAMPLE = '- Frost Bolt (max 5): Cold damage +5%';

export default function SlotPicker({
  anchor, opener, choices, groups, stats, filterStats, used, recent, noteState, noteTitle, onPick, onClose, onOpenNote,
  onCreateNote, onEditSkills, onCreateSkill, onHelp, creating,
}) {
  const listed = noteState === 'ok' ? choices : [];
  const missing = noteState === 'none' || noteState === 'missing';
  const bare = noteState === 'ok' && choices.length === 0;
  return (
    <CatalogPicker label="Skill for this slot" noun="skills" anchor={anchor} opener={opener} entries={listed}
      stage={noteState} groups={groups} stats={stats} filterStats={filterStats} tuck used={used} recent={recent}
      onPick={onPick} onClose={onClose}
      edit={onEditSkills && { label: 'Edit in Library…', icon: <FiEdit2 size={12} />, popup: 'dialog', run: onEditSkills }}
      create={onCreateSkill && { label: (query) => `+ Create “${query}” in Library`, run: onCreateSkill }}>
      {noteState === 'loading' && <p className="build-slot-help">Loading the build data note…</p>}
      {noteState === 'error' && <p className="build-slot-help">Could not load the build data note.</p>}
      {missing && (
        <p className="build-slot-help">
          {noteState === 'none' ? 'This build has no data note.' : 'The build data note is missing or was deleted.'}
          {' '}Slots pick from the skills listed under “# Skills” in it, one per line: <code>{EXAMPLE}</code>
        </p>
      )}
      {bare && (
        <p className="build-slot-help">
          “{noteTitle}” lists no skills. Add them under a “# Skills” heading, one per line: <code>{EXAMPLE}</code>
        </p>
      )}
      {missing && onCreateNote && (
        // Not disabled while busy: that would drop the focus out of the picker.
        <button type="button" className="build-catalog-action" aria-disabled={creating}
          onClick={() => { if (!creating) onCreateNote(); }}>
          <FiFilePlus size={13} aria-hidden="true" />{creating ? 'Creating…' : 'Create build data note'}
        </button>
      )}
      {bare && onEditSkills && (
        <button type="button" className="build-catalog-action" aria-haspopup="dialog" onClick={onEditSkills}>
          <FiEdit2 size={13} aria-hidden="true" />Open Library…
        </button>
      )}
      {bare && onOpenNote && (
        <button type="button" className="build-catalog-action" onClick={onOpenNote}>
          <FiExternalLink size={13} aria-hidden="true" />Open note
        </button>
      )}
      {(missing || bare) && (
        <button type="button" className="build-catalog-action" aria-haspopup="dialog" onClick={onHelp}>
          <FiHelpCircle size={13} aria-hidden="true" />Data note format…
        </button>
      )}
    </CatalogPicker>
  );
}
