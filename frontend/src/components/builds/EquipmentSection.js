'use client';

// A grid of equipment slots. The items a slot can hold come from the build's data
// note, under the heading named like the slot's type.
//   canPlay    gear can be swapped
//   canDefine  slots can be added (drag a chip, or tap an empty cell), moved
//              (drag, or Move and tap a cell) and removed
// Columns with no slot in them only show while slots can be placed.

import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, IconButton, Input, Select, Tooltip } from '@chakra-ui/react';
import { FiAlertTriangle, FiCheck, FiExternalLink, FiMove, FiPlus, FiX } from 'react-icons/fi';
import HoldToDelete from '@/components/HoldToDelete';
import BuildField from '@/components/builds/BuildField';
import ModList from '@/components/builds/ModList';
import { problemText } from '@/components/builds/problemText';
import { useBuildNote } from '@/components/builds/useBuild';
import { useAuth } from '@/context/AuthContext';
import useGridDrag from '@/components/builds/useGridDrag';
import { useApiBase } from '@/components/builds/useBuild';
import {
  LIMITS, MISSING, addSlot, equipItem, firstFreeCell, gridRows, moveSlot, nameKey, removeSlot, resolveSlot,
  setColumns, setSlotType, slotAt, slotTypes,
} from '@/utils/buildCalc.mjs';

function ItemIcon({ item, apiBase }) {
  if (!item?.icon) return null;
  const src = item.icon.startsWith('/') ? `${apiBase}${item.icon}` : item.icon;
  return <img className="note-icon build-item-icon" src={src} alt="" draggable={false} referrerPolicy="no-referrer" />;
}

function SlotPanel({ section, slot, noteId, note, totals, apiBase, canPlay, canDefine, moving, onMove, onChange, notesApi }) {
  const { status, item, items } = resolveSlot(noteId, slot, note);
  const equip = (name) => onChange((d) => equipItem(d, section.id, slot.id, name));
  return (
    <div className="build-slot-panel">
      {canDefine && (
        <div className="build-row">
          <BuildField lazy label="Slot type" value={slot.type} maxLength={LIMITS.slotType}
            onCommit={(type) => onChange((d) => setSlotType(d, section.id, slot.id, type.trim()))} />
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
      {canPlay && (
        <div className="build-picks">
          {items?.map((choice) => {
            const on = nameKey(choice.name) === nameKey(slot.item);
            return (
              <Button key={choice.name} size="xs" variant="secondary" height="auto" py={1} whiteSpace="normal"
                className={on ? 'build-pick-on' : undefined} aria-pressed={on} onClick={() => equip(choice.name)}>
                <span className="build-pick-label">
                  <ItemIcon item={choice} apiBase={apiBase} />
                  <span>{choice.name}</span>
                  <ModList mods={choice.mods} stats={totals.stats} />
                </span>
              </Button>
            );
          })}
          {slot.item && (
            <Tooltip label="Unequip item" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="ghost" icon={<FiX size={13} />}
                aria-label="Unequip" title="Unequip item" onClick={() => equip('')} />
            </Tooltip>
          )}
        </div>
      )}
      {!slot.item && !noteId && <div className="build-muted">Choose a build data note to equip items.</div>}
      {!slot.item && note?.status === 'ok' && !items && (
        <div className="build-muted">The build data note has no “{slot.type}” heading.</div>
      )}
      {items?.length === 0 && <div className="build-muted">No items listed under “{slot.type}” yet.</div>}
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

// The type of a new slot, for the cell that was tapped or dropped on.
function NewSlotForm({ types, onAdd, onCancel }) {
  const [type, setType] = useState('');
  const listId = useId();
  return (
    <form className="build-add" onSubmit={(e) => { e.preventDefault(); if (type.trim()) onAdd(type.trim()); }}>
      <Input size="xs" className="build-field" autoFocus value={type} maxLength={LIMITS.slotType} list={listId}
        placeholder="Slot type, e.g. Ring" aria-label="Slot type" onChange={(e) => setType(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }} />
      <datalist id={listId}>{types.map((t) => <option key={t} value={t} />)}</datalist>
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
  gameId, section, data, note, totals, canPlay, canDefine, onChange, notesApi,
}) {
  const { noteId } = data;
  const apiBase = useApiBase();
  const [selectedId, setSelectedId] = useState(null);
  const [adding, setAdding] = useState(null); // { col, row } awaiting a type
  const [moveWaiting, setMoving] = useState(false); // the selected slot waits for a destination
  const moving = canDefine && moveWaiting;
  const selected = section.slots.find((s) => s.id === selectedId);
  const full = section.slots.length >= LIMITS.slots;

  // Slot types in use, then the headings of the note.
  const types = slotTypes(section);
  const listed = new Set(types.map(nameKey));
  for (const { name, items } of note?.catalog?.types.values() ?? []) {
    if (items.length && !listed.has(nameKey(name))) types.push(name);
  }

  const used = gridRows(section);
  const rows = canDefine ? Math.min(LIMITS.rows, Math.max(2, used + 1)) : used;
  // Every column while editing the layout; otherwise only those holding a slot.
  const columns = canDefine
    ? Array.from({ length: section.columns }, (_, i) => i)
    : [...new Set(section.slots.map((s) => s.col))].sort((a, b) => a - b);

  const add = (type, cell) => {
    if (!canDefine) return;
    onChange((d) => addSlot(d, section.id, { type, ...cell }));
    setAdding(null);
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
        cells.push(
          <button type="button" key={slot.id} aria-pressed={slot.id === selectedId}
            className={`build-slot${slot.item ? '' : ' empty'}${slot.id === selectedId ? ' selected' : ''}${problem ? ' problem' : ''}${canDefine ? ' movable' : ''}${source}${target}`}
            data-cell={key}
            title={`${slot.type}: ${slot.item || 'empty'}${problem ? ' (missing)' : ''}`}
            {...draggable({ slot: slot.id }, slot.type)}
            onClick={() => {
              if (moving && selected) return move(selected.id, col, row);
              setAdding(null);
              return setSelectedId(slot.id === selectedId ? null : slot.id);
            }}>
            <span className="build-slot-name">{slot.type}</span>
            {problem ? <FiAlertTriangle size={14} aria-label="Missing" /> : <ItemIcon item={item} apiBase={apiBase} />}
            <span className="build-slot-item">{item?.name ?? (slot.item || 'empty')}</span>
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
          <label className="build-columns">
            <span className="build-muted">Columns</span>
            <Select size="xs" w="60px" className="build-field" value={section.columns}
              onChange={(e) => onChange((d) => setColumns(d, section.id, Number(e.target.value)))}>
              {Array.from({ length: LIMITS.columns }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </Select>
          </label>
        </>
      )}
      {!canDefine && section.slots.length === 0 && <div className="build-empty">No equipment slots yet.</div>}
      {rows > 0 && (
        <div ref={gridRef} className="build-grid"
          style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(46px, ${canDefine ? '1fr' : '120px'}))` }}>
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
        <NewSlotForm key={`${adding.col},${adding.row}`} types={types}
          onAdd={(type) => add(type, adding)} onCancel={() => setAdding(null)} />
      )}
      {selected && (
        <SlotPanel key={selected.id} section={section} slot={selected} noteId={noteId} note={note} totals={totals}
          apiBase={apiBase}
          canPlay={canPlay} canDefine={canDefine} moving={moving} onMove={() => setMoving((v) => !v)}
          onChange={onChange} notesApi={notesApi} />
      )}
    </div>
  );
}
