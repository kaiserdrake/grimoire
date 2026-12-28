'use client';

// A grid of equipment slots. Slot types are the headings under the data note's
// "# Items" (or typed in), and the items a slot can hold are listed under its own.
//   canPlay    gear can be swapped
//   canDefine  slots can be added (drag a chip, or tap an empty cell), moved
//              (drag, or Move and tap a cell) and removed, and the grid sized
// A slot shows an icon for its type, then the equipped item. Columns with no slot
// in them only show while slots can be placed; one column spans the section.

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, IconButton, Input, Select, Tooltip } from '@chakra-ui/react';
import {
  FiAlertTriangle, FiCheck, FiChevronDown, FiEdit2, FiExternalLink, FiList, FiMove, FiPlus, FiX,
} from 'react-icons/fi';
import HoldToDelete from '@/components/HoldToDelete';
import BuildField from '@/components/builds/BuildField';
import CatalogPicker from '@/components/builds/CatalogPicker';
import ModList from '@/components/builds/ModList';
import SlotIcon from '@/components/builds/SlotIcon';
import { problemText } from '@/components/builds/problemText';
import { useBuildNote } from '@/components/builds/useBuild';
import { useAuth } from '@/context/AuthContext';
import useGridDrag from '@/components/builds/useGridDrag';
import { useApiBase } from '@/components/builds/useBuild';
import {
  LIMITS, MISSING, addSlot, equipItem, firstFreeCell, gridRows, moveSlot, nameKey, removeSlot, resolveSlot,
  setColumns, setRows, setSlotType, slotAt, slotTypes,
} from '@/utils/buildCalc.mjs';
import { chipStats, recentKey } from '@/utils/catalogSearch.mjs';

function ItemIcon({ item, apiBase }) {
  if (!item?.icon) return null;
  const src = item.icon.startsWith('/') ? `${apiBase}${item.icon}` : item.icon;
  return (
    <img className="note-icon build-item-icon" src={src} alt="" loading="lazy" draggable={false}
      referrerPolicy="no-referrer" />
  );
}

const CUSTOM = '\u0000custom'; // no slot type can be this
// The headings under "# Items" in the data note.
const noteTypes = (note) => [...note?.catalog?.types.values() ?? []].map((t) => t.name);

// A slot type: one the note has a heading for, or any typed in. `input` is what
// types it, when there are no headings or "Custom type" is chosen.
function TypeSelect({ value, types, input, onPick, autoFocus }) {
  const [custom, setCustom] = useState(false);
  const known = types.find((t) => nameKey(t) === nameKey(value));
  if (!types.length) return input();
  if (custom) {
    return (
      <>
        {input()}
        <Tooltip label="Back to the note’s types" hasArrow placement="top" openDelay={300}>
          <IconButton size="xs" variant="ghost" flexShrink={0} icon={<FiList size={13} />}
            aria-label="Back to the note’s types" title="Back to the note’s types" onClick={() => setCustom(false)} />
        </Tooltip>
      </>
    );
  }
  return (
    <Select size="xs" w="auto" className="build-field build-picker" aria-label="Slot type" autoFocus={autoFocus}
      value={known ?? value} onChange={(e) => (e.target.value === CUSTOM ? setCustom(true) : onPick(e.target.value))}>
      {!value && <option value="" disabled>Slot type…</option>}
      {value && !known && <option value={value}>{value}</option>}
      {types.map((t) => <option key={t} value={t}>{t}</option>)}
      <option value={CUSTOM}>Custom type…</option>
    </Select>
  );
}

// The equipped item, and the picker of those listed for the slot's type. A missing
// one stays chosen until changed.
function ItemChooser({
  slot, items, status, stats, filterStats, apiBase, recent, onPick, onLibrary,
}) {
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const found = items?.find((i) => nameKey(i.name) === nameKey(slot.item));
  const name = found?.name ?? slot.item;
  const close = (focus) => {
    setOpen(false);
    if (focus) requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  };
  return (
    <>
      <Button ref={button} size="sm" variant="secondary" className="build-item-trigger"
        aria-haspopup="dialog" aria-expanded={open} aria-label={`Item in ${slot.type}: ${name || 'empty'}`}
        rightIcon={<FiChevronDown size={13} aria-hidden="true" />} onClick={() => setOpen((v) => !v)}>
        <span className="build-catalog-clip">
          {name ? `${name}${MISSING.includes(status) ? ' (missing)' : ''}` : 'Choose item…'}
        </span>
      </Button>
      {open && (
        <CatalogPicker label={`Item in ${slot.type}`} noun={`${slot.type} items`} entries={items ?? []}
          anchor={() => button.current} opener={() => button.current} stats={stats} filterStats={filterStats}
          current={slot.item} recent={recent} icon={(item) => <ItemIcon item={item} apiBase={apiBase} />}
          onPick={(picked) => { onPick(picked); close(true); }}
          onClear={() => { onPick(''); close(true); }} onClose={close}
          edit={onLibrary && {
            label: 'Edit in Library…', icon: <FiEdit2 size={12} />, popup: 'dialog',
            run: () => { setOpen(false); onLibrary({ select: slot.item }, button.current); },
          }}
          create={onLibrary && {
            label: (query) => `+ Create “${query}” in Library`,
            run: (query) => { setOpen(false); onLibrary({ name: query }, button.current); },
          }}>
          <p className="build-slot-help">
            {status === 'loading' ? 'Loading the build data note…' : `There are no “${slot.type}” items to pick.`}
          </p>
          {slot.item && (
            <button type="button" className="build-catalog-action" onClick={() => { onPick(''); close(true); }}>
              <FiX size={13} aria-hidden="true" />Clear slot
            </button>
          )}
        </CatalogPicker>
      )}
    </>
  );
}

function SlotPanel({
  gameId, section, slot, noteId, note, totals, canPlay, canDefine, moving, onMove, onChange, notesApi, openLibrary,
}) {
  const apiBase = useApiBase();
  const { status, item, items } = resolveSlot(noteId, slot, note);
  // The Library at the items of this slot's type.
  const onLibrary = canPlay && note?.status === 'ok'
    ? (start, opener) => openLibrary({ kind: 'items', group: slot.type, ...start }, opener) : undefined;
  const setType = (type) => onChange((d) => setSlotType(d, section.id, slot.id, type.trim()));
  return (
    <div className="build-slot-panel">
      {!canDefine && <div className="build-muted">{slot.type}</div>}
      {canDefine && (
        <div className="build-row build-wrap">
          <TypeSelect value={slot.type} types={noteTypes(note)} onPick={setType}
            input={() => <BuildField lazy label="Slot type" value={slot.type} maxLength={LIMITS.slotType} onCommit={setType} />} />
          <Tooltip label={moving ? 'Cancel move (or tap a cell)' : 'Move slot to another cell'} hasArrow placement="top" openDelay={300}>
            <IconButton size="xs" variant={moving ? 'primary' : 'secondary'} flexShrink={0} aria-pressed={moving}
              icon={<FiMove size={12} />} aria-label={moving ? 'Cancel move' : 'Move slot'}
              title={moving ? 'Cancel move (or tap a cell)' : 'Move slot to another cell'}
              onClick={onMove} />
          </Tooltip>
          {moving && <span className="build-hint">Tap a cell</span>}
          <HoldToDelete onDelete={() => onChange((d) => removeSlot(d, section.id, slot.id))} />
        </div>
      )}
      {MISSING.includes(status) && (
        <div className="build-warning">
          <FiAlertTriangle size={12} aria-hidden="true" />
          {problemText(status, slot.item, `“${slot.type}”`)}
        </div>
      )}
      {canPlay && (slot.item || items?.length > 0) && (
        <ItemChooser slot={slot} items={items} status={status} stats={totals.stats}
          filterStats={chipStats(totals.stats, note?.catalog?.attributes)} apiBase={apiBase}
          recent={noteId ? recentKey(gameId, noteId, `item:${nameKey(slot.type)}`) : null}
          onPick={(name) => onChange((d) => equipItem(d, section.id, slot.id, name))}
          onLibrary={onLibrary} />
      )}
      {!slot.item && !noteId && <div className="build-muted">Choose a build data note to equip items.</div>}
      {!slot.item && note?.status === 'ok' && !items && (
        <div className="build-muted">The build data note has no “{slot.type}” heading.</div>
      )}
      {items?.length === 0 && <div className="build-muted">No items listed under “{slot.type}” yet.</div>}
      {onLibrary && !items?.length && (
        <Button size="xs" variant="ghost" alignSelf="flex-start" leftIcon={<FiPlus size={12} />} aria-haspopup="dialog"
          onClick={(e) => onLibrary({ name: '' }, e.currentTarget)}>
          Add an item in Library
        </Button>
      )}
      {item ? (
        <div className="build-item-detail">
          <div className="build-item-name">{item.name}</div>
          <div className="build-mods"><ModList mods={item.mods} effects={item.effects} stats={totals.stats} /></div>
          {item.notes && <div className="build-notes">{item.notes}</div>}
        </div>
      ) : (!slot.item && !canPlay && <div className="build-muted">Nothing equipped.</div>)}
      {canPlay && !canDefine && notesApi && note?.status === 'ok' && (
        <Tooltip label="Open data note" hasArrow placement="top" openDelay={300}>
          <IconButton size="xs" variant="ghost" alignSelf="flex-start" icon={<FiExternalLink size={12} />}
            aria-label="Open data note" title="Open data note"
            onClick={() => notesApi.open(noteId, note.ptId)} />
        </Tooltip>
      )}
    </div>
  );
}

// The type of a new slot, for the cell that was tapped or dropped on. `types` are
// the note's headings; `used` are those the section already has.
function NewSlotForm({ types, used, onAdd, onCancel }) {
  const [type, setType] = useState('');
  const listId = useId();
  return (
    <form className="build-add" onSubmit={(e) => { e.preventDefault(); if (type.trim()) onAdd(type.trim()); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }}>
      <TypeSelect value={type} types={types} onPick={setType} autoFocus
        input={() => (
          <>
            <Input size="xs" className="build-field" autoFocus value={type} maxLength={LIMITS.slotType} list={listId}
              placeholder="Slot type, e.g. Ring" aria-label="Slot type" onChange={(e) => setType(e.target.value)} />
            <datalist id={listId}>{used.map((t) => <option key={t} value={t} />)}</datalist>
          </>
        )} />
      <Tooltip label="Add slot" hasArrow placement="top" openDelay={300}>
        <IconButton type="submit" size="xs" variant="primary" icon={<FiCheck size={13} />}
          aria-label="Add slot" title="Add slot" isDisabled={!type.trim()} />
      </Tooltip>
      <Tooltip label="Cancel" hasArrow placement="top" openDelay={300}>
        <IconButton size="xs" variant="ghost" icon={<FiX size={13} />}
          aria-label="Cancel" title="Cancel" onClick={onCancel} />
      </Tooltip>
    </form>
  );
}

// The note an earlier shape chose for this section alone.
function OldNoteHint({ gameId, noteId, notesApi }) {
  const { user } = useAuth();
  const note = useBuildNote(gameId, noteId, user?.id ?? null);
  if (note?.status !== 'ok') return null;
  return (
    <div className="build-row build-wrap build-muted">
      <span>This section used the note “{note.title}”. Copy the lines of missing items into the build data note.</span>
      {notesApi && (
        <Tooltip label="Open that note" hasArrow placement="top" openDelay={300}>
          <IconButton size="xs" variant="ghost" icon={<FiExternalLink size={12} />}
            aria-label="Open that note" title="Open that note"
            onClick={() => notesApi.open(noteId, note.ptId)} />
        </Tooltip>
      )}
    </div>
  );
}

export default function EquipmentSection({
  gameId, section, data, note, totals, canPlay, canDefine, onChange, notesApi, openLibrary,
}) {
  const { noteId } = data;
  const apiBase = useApiBase();
  const [selectedId, setSelectedId] = useState(null);
  const [adding, setAdding] = useState(null); // { col, row } awaiting a type
  const [moveWaiting, setMoving] = useState(false); // the selected slot waits for a destination
  const moving = canDefine && moveWaiting;
  const selected = section.slots.find((s) => s.id === selectedId);
  const atLimit = section.slots.length >= LIMITS.slots;
  const full = atLimit || !firstFreeCell(section);
  const [notice, setNotice] = useState(''); // what the last resize had to do

  // Slot types in use, then the headings of the note.
  const types = slotTypes(section);
  const listed = new Set(types.map(nameKey));
  for (const { name, items } of note?.catalog?.types.values() ?? []) {
    if (items.length && !listed.has(nameKey(name))) types.push(name);
  }

  const used = gridRows(section);
  const rows = canDefine ? section.rows ?? Math.min(LIMITS.rows, Math.max(2, used + 1)) : used;
  // Every column while editing the layout; otherwise only those holding a slot.
  const columns = canDefine
    ? Array.from({ length: section.columns }, (_, i) => i)
    : [...new Set(section.slots.map((s) => s.col))].sort((a, b) => a - b);

  const add = (type, cell) => {
    if (!canDefine) return;
    onChange((d) => addSlot(d, section.id, { type, ...cell }));
    setAdding(null);
  };
  // Resizing never removes a slot; say what it moved.
  const resize = (change) => {
    const next = change(data).sections.find((s) => s.id === section.id);
    const places = new Map(section.slots.map((s) => [s.id, `${s.col},${s.row}`]));
    const moved = next.slots.filter((s) => places.get(s.id) !== `${s.col},${s.row}`).length;
    setNotice([
      moved > 0 && `Moved ${moved} ${moved === 1 ? 'slot' : 'slots'} to fit.`,
      section.rows && next.rows > section.rows && `Rows raised to ${next.rows} so every slot has a cell.`,
    ].filter(Boolean).join(' '));
    onChange(change);
  };
  const move = (slotId, col, row) => {
    if (!canDefine) return;
    onChange((d) => moveSlot(d, section.id, slotId, col, row));
    setMoving(false);
  };

  const { drag, gridRef, handle, cancel } = useGridDrag(({ slot, type }, col, row) => {
    if (slot) move(slot, col, row);
    else if (slotAt(section, col, row)) return;
    else if (type) add(type, { col, row });
    else {
      setSelectedId(null);
      setAdding({ col, row });
    }
  });
  const draggable = (payload, label) => (canDefine ? handle(payload, label) : {});

  // Nothing half done survives a lock.
  useEffect(() => {
    if (canDefine) return;
    setMoving(false);
    setAdding(null);
    setNotice('');
    cancel();
  }, [canDefine]); // eslint-disable-line react-hooks/exhaustive-deps

  const cells = [];
  for (let row = 0; row < rows; row += 1) {
    for (const col of columns) {
      const key = `${col},${row}`;
      const slot = slotAt(section, col, row);
      const target = drag?.over === key ? ' over' : '';
      const source = slot && drag?.payload.slot === slot.id ? ' dragging' : '';
      if (slot) {
        const { status, item } = resolveSlot(noteId, slot, note);
        const problem = MISSING.includes(status);
        const label = `${slot.type}: ${slot.item || 'empty'}${problem ? ' (missing)' : ''}`;
        cells.push(
          <button type="button" key={slot.id} aria-pressed={slot.id === selectedId}
            className={`build-slot${slot.item ? '' : ' empty'}${slot.id === selectedId ? ' selected' : ''}${problem ? ' problem' : ''}${canDefine ? ' movable' : ''}${source}${target}`}
            data-cell={key}
            aria-label={label} title={label}
            {...draggable({ slot: slot.id }, slot.type)}
            onClick={() => {
              if (moving && selected) return move(selected.id, col, row);
              setAdding(null);
              return setSelectedId(slot.id === selectedId ? null : slot.id);
            }}>
            <span className="build-slot-box">
              <span className="build-slot-body">
                {/* The item's own image, when its note has one, says more than the type's icon. */}
                {item?.icon ? <ItemIcon item={item} apiBase={apiBase} /> : <SlotIcon type={slot.type} />}
                {slot.item && <span className="build-slot-item">{item?.name ?? slot.item}</span>}
                {problem && <FiAlertTriangle size={14} aria-hidden="true" />}
              </span>
            </span>
          </button>,
        );
      } else if (canDefine) {
        cells.push(
          <button type="button" key={key} disabled={full && !moving}
            className={`build-cell${adding?.col === col && adding?.row === row ? ' selected' : ''}${target}`}
            aria-label={`${moving ? 'Move here' : 'Add slot'}: row ${row + 1}, column ${col + 1}`}
            data-cell={key}
            onClick={() => {
              if (moving && selected) return move(selected.id, col, row);
              setSelectedId(null);
              return setAdding({ col, row });
            }}>
            <FiPlus size={12} aria-hidden="true" />
          </button>,
        );
      } else cells.push(<span key={key} />);
    }
  }

  const tapChip = (type) => {
    const cell = firstFreeCell(section);
    if (!cell) return;
    if (type) add(type, cell);
    else setAdding(cell);
  };

  return (
    <div className="build-pane"
      onKeyDown={(e) => { if (moving && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMoving(false); } }}>
      {canDefine && (
        <>
          <div className="build-palette">
            <span className="build-muted">Drag onto the grid, or tap a cell:</span>
            {[null, ...types].map((type) => (
              <button type="button" key={type ?? ''} className="build-chip" disabled={full}
                {...draggable(type ? { type } : {}, type ?? 'New slot')} onClick={() => tapChip(type)}>
                <FiPlus size={11} aria-hidden="true" />{type ?? 'New slot'}
              </button>
            ))}
          </div>
          <div className="build-row build-wrap">
            <label className="build-columns">
              <span className="build-muted">Columns</span>
              <Select size="xs" w="auto" className="build-field build-picker" value={section.columns}
                onChange={(e) => resize((d) => setColumns(d, section.id, Number(e.target.value)))}>
                {Array.from({ length: LIMITS.columns }, (_, i) => {
                  const small = section.slots.length > (i + 1) * LIMITS.rows;
                  return <option key={i} value={i + 1} disabled={small}>{i + 1}{small ? ' – too small' : ''}</option>;
                })}
              </Select>
            </label>
            <label className="build-columns">
              <span className="build-muted">Rows</span>
              <Select size="xs" w="auto" className="build-field build-picker" value={section.rows ?? 0}
                onChange={(e) => resize((d) => setRows(d, section.id, Number(e.target.value)))}>
                <option value={0}>Auto</option>
                {Array.from({ length: LIMITS.rows }, (_, i) => {
                  const small = section.slots.length > (i + 1) * section.columns;
                  return <option key={i} value={i + 1} disabled={small}>{i + 1}{small ? ' – too small' : ''}</option>;
                })}
              </Select>
            </label>
          </div>
          {notice && <div className="build-muted" role="status">{notice}</div>}
          {full && !atLimit && <div className="build-muted">Every cell is taken. Add rows or columns for more slots.</div>}
        </>
      )}
      {!canDefine && section.slots.length === 0 && <div className="build-empty">No equipment slots yet.</div>}
      {rows > 0 && (
        <div ref={gridRef} className={`build-grid${section.columns === 1 ? ' list' : ''}`}
          style={{ gridTemplateColumns: section.columns === 1 ? 'minmax(0, 1fr)'
            : `repeat(${columns.length}, minmax(46px, ${canDefine ? '1fr' : 'var(--build-cell-max, 120px)'}))` }}>
          {cells}
        </div>
      )}
      {drag && createPortal(
        <div className="build-drag-ghost" aria-hidden="true" style={{ left: drag.x, top: drag.y }}>{drag.label}</div>,
        document.body,
      )}
      {section.oldNoteId && section.slots.some((s) => MISSING.includes(resolveSlot(noteId, s, note).status)) && (
        <OldNoteHint gameId={gameId} noteId={section.oldNoteId} notesApi={notesApi} />
      )}
      {canDefine && adding && (
        <NewSlotForm key={`${adding.col},${adding.row}`} types={noteTypes(note)} used={types}
          onAdd={(type) => add(type, adding)} onCancel={() => setAdding(null)} />
      )}
      {selected && (
        <SlotPanel key={selected.id} gameId={gameId} section={section} slot={selected} noteId={noteId} note={note} totals={totals}
          canPlay={canPlay} canDefine={canDefine} moving={moving} onMove={() => setMoving((v) => !v)}
          onChange={onChange} notesApi={notesApi} openLibrary={openLibrary} />
      )}
    </div>
  );
}
