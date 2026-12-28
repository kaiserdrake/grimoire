'use client';

// The Library's two ways into the entries: the groups (or slot types), as a rail
// or a strip, and the list itself.

import { useState } from 'react';
import { Button, IconButton, Input, Tooltip } from '@chakra-ui/react';
import { FiCheck, FiPlus, FiX } from 'react-icons/fi';
import CatalogRow from '@/components/builds/CatalogRow';

//   groups   [{ key, label, count, inBuild? }]
//   onAdd    (name) => why it can't be one, or nothing
export function LibraryRail({ groups, active, strip, noun, onPick, onAdd, disabled }) {
  const [name, setName] = useState(null); // null: not adding one
  const [problem, setProblem] = useState('');
  const stop = () => { setName(null); setProblem(''); };
  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const why = onAdd(name.trim());
    if (why) setProblem(why);
    else stop();
  };
  return (
    <div className={strip ? 'build-library-strip' : 'build-library-rail'} role="group"
      aria-label={strip ? `${noun}s` : undefined}>
      {!strip && <div className="build-catalog-label">{noun}s</div>}
      {groups.map((g) => (
        <button type="button" key={g.key} className={strip ? 'build-filter-chip' : 'build-library-group'}
          aria-pressed={active === g.key} onClick={() => onPick(g.key)}>
          <span className="build-catalog-clip">{g.label}</span>
          {g.inBuild && <span className="build-library-dot" role="img" aria-label="In this build" title="In this build" />}
          <span className="build-muted tabular-nums">{g.count}</span>
        </button>
      ))}
      {name === null ? (
        <Button size="xs" variant="ghost" flexShrink={0} alignSelf="flex-start" leftIcon={<FiPlus size={12} />}
          isDisabled={disabled} onClick={() => setName('')}>
          {noun}
        </Button>
      ) : (
        <form className="build-add build-library-newgroup" onSubmit={submit}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); } }}>
          <Input size="xs" className="build-field" autoFocus value={name} placeholder={`New ${noun.toLowerCase()}`}
            aria-label={`New ${noun.toLowerCase()}`} onChange={(e) => { setName(e.target.value); setProblem(''); }} />
          <Tooltip label="Add an entry to it" hasArrow placement="top" openDelay={300}>
            <IconButton type="submit" size="xs" variant="primary" icon={<FiCheck size={12} />} aria-label={`Add ${noun.toLowerCase()}`}
              isDisabled={!name.trim()} />
          </Tooltip>
          <IconButton size="xs" variant="ghost" icon={<FiX size={12} />} aria-label="Cancel" title="Cancel" onClick={stop} />
          {problem && <span className="build-warning" role="alert">{problem}</span>}
        </form>
      )}
    </div>
  );
}

//   rows       the entries to show
//   cursor     id of the highlighted one; `open` that of the one being edited
//   checked    Set of ids, or null outside select mode
//   inBuild    Set of ids
export function LibraryRows({
  listRef, id, rows, cursor, open, checked, inBuild, stats, icon, label, showGroup, onRow, onKeyDown,
}) {
  const optionId = (i) => `${id}-${i}`;
  const at = rows.findIndex((e) => e.id === cursor);
  return (
    <div ref={listRef} role="listbox" aria-label={label} aria-multiselectable={checked ? true : undefined} tabIndex={0}
      aria-activedescendant={at < 0 ? undefined : optionId(at)} onKeyDown={onKeyDown}>
      {rows.map((entry, i) => (
        <div key={entry.id} id={optionId(i)} role="option" data-entry={i}
          aria-selected={checked ? checked.has(entry.id) : entry.id === open}
          className={`build-library-row${entry.id === open ? ' open' : ''}${entry.id === cursor ? ' active' : ''}`}
          onClick={(e) => onRow(entry, e)}
          // Shift-click selects rows, not text.
          onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}>
          {checked && <span className={`build-library-check${checked.has(entry.id) ? ' on' : ''}`} aria-hidden="true">
            {checked.has(entry.id) && <FiCheck size={11} />}
          </span>}
          <span className="build-library-row-main">
            <CatalogRow entry={entry} stats={stats} icon={icon?.(entry)} used={inBuild.has(entry.id)}
              note={showGroup ? entry.group || 'Ungrouped' : undefined} />
          </span>
        </div>
      ))}
    </div>
  );
}
