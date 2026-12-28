'use client';

// The Build Library: every skill and item of a build data note, to find, edit,
// organise and import. It writes the note itself, only the entries touched
// (noteCatalog.mjs), never over newer text (noteWrite.mjs), and once per action
// however many entries that changes. The one place a build writes to an existing
// note. The note itself can be renamed by the title.
//   initial        { kind: 'skills' | 'items', group?, name?, select? }: where to
//                  start; `name` starts a new entry, `select` opens one
//   onChange       edits the build: a rename carries its picks along
//   onOpenNote     opens the note in the Notes tab; absent where it can't
//   finalFocusRef  where the focus returns

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertDialog, AlertDialogBody, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogOverlay,
  Button, IconButton, Input, Modal, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay, Select, Spinner, Tooltip,
} from '@chakra-ui/react';
import { FiAlertTriangle, FiCheck, FiClipboard, FiEdit2, FiExternalLink, FiPlus, FiX } from 'react-icons/fi';
import FilterChips from '@/components/builds/FilterChips';
import LibraryEditor from '@/components/builds/LibraryEditor';
import LibraryImport from '@/components/builds/LibraryImport';
import { LibraryRail, LibraryRows } from '@/components/builds/LibraryList';
import { fillName } from '@/components/builds/FillPicker';
import { useApiBase, useMediaQuery } from '@/components/builds/useBuild';
import { useTabState } from '@/context/TabStateContext';
import { api } from '@/utils/api';
import { noteCache } from '@/utils/builds';
import {
  COLOR_FILLS, ELEMENT_FILLS, itemUses, nameKey, renameItemPicks, renameSkillPicks, sectionsOfType, skillUses,
} from '@/utils/buildCalc.mjs';
import { chipStats, facets, searchEntries } from '@/utils/catalogSearch.mjs';
import { LIMITS, applyChanges, entryId, entryProblem, readCatalog } from '@/utils/noteCatalog.mjs';
import { NOTE_LOCKED, isNoteLocked, settleNote, writeNote } from '@/utils/noteWrite.mjs';

const PAGE = 100; // rows rendered at a time
const UNGROUPED = '\u0000none';
const NEW = '\u0000new';
const KIND = { skills: 'skill', items: 'item' };
const EMPTY = { name: '', group: '', max: '1', fill: '', modsText: '', description: '', icon: '' };
const NOTHING = { skills: [], items: [], attributes: [], groups: [], types: [] };
const formOf = (e) => ({
  name: e.name, group: e.group, max: String(e.max ?? 1), fill: e.fill ?? '', modsText: e.modsText,
  description: e.description, icon: e.icon ?? '',
});
const fieldsOf = (form) => ({ ...form, max: Number(form.max) });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function Confirm({ title, children, action, onConfirm, onCancel }) {
  const cancelRef = useRef(null);
  return (
    <AlertDialog isOpen onClose={onCancel} leastDestructiveRef={cancelRef} isCentered>
      <AlertDialogOverlay />
      <AlertDialogContent mx={3}>
        <AlertDialogHeader fontSize="sm">{title}</AlertDialogHeader>
        <AlertDialogBody fontSize="sm">{children}</AlertDialogBody>
        <AlertDialogFooter gap={2}>
          <Button size="sm" variant="ghost" ref={cancelRef} onClick={onCancel}>Cancel</Button>
          <Button size="sm" variant="danger" onClick={onConfirm}>{action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// What can be done with the ticked entries, each as one change to the note.
function BulkBar({ kind, count, hidden, groups, disabled, onMove, onColour, onDelete, onClear }) {
  const [to, setTo] = useState(null); // null: nothing chosen
  const [name, setName] = useState('');
  const [fill, setFill] = useState(null);
  const item = kind === 'items';
  const heading = item ? 'slot type' : 'group';
  const target = to === NEW ? name.trim() || null : to;
  return (
    <div className="build-library-bulk" role="group" aria-label="Selected entries">
      <strong className="tabular-nums">{count} selected{hidden ? ` (${hidden} not shown)` : ''}</strong>
      <span className="build-row">
        <Select size="xs" w="auto" maxW="11rem" className="build-field build-picker" aria-label={`Move to ${heading}`}
          value={to ?? '\u0000'} onChange={(e) => setTo(e.target.value)}>
          <option value={'\u0000'} disabled>Move to…</option>
          {!item && <option value="">Ungrouped</option>}
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          <option value={NEW}>New {heading}…</option>
        </Select>
        {to === NEW && (
          <Input size="xs" w="8rem" className="build-field" autoFocus value={name} maxLength={LIMITS.group}
            aria-label={`New ${heading}`} placeholder={`New ${heading}`} onChange={(e) => setName(e.target.value)} />
        )}
        <Button size="xs" variant="secondary" isDisabled={disabled || target === null} onClick={() => onMove(target)}>Move</Button>
      </span>
      {!item && (
        <span className="build-row">
          <Select size="xs" w="auto" className="build-field build-picker" aria-label="Colour"
            value={fill ?? '\u0000'} onChange={(e) => setFill(e.target.value)}>
            <option value={'\u0000'} disabled>Colour…</option>
            <option value="">No colour</option>
            {[...COLOR_FILLS, ...ELEMENT_FILLS].map((f) => <option key={f} value={f}>{fillName(f)}</option>)}
          </Select>
          <Button size="xs" variant="secondary" isDisabled={disabled || fill === null} onClick={() => onColour(fill)}>Set colour</Button>
        </span>
      )}
      <Button size="xs" variant="danger" isDisabled={disabled} onClick={onDelete}>Delete</Button>
      <Button size="xs" variant="ghost" onClick={onClear}>Clear</Button>
    </div>
  );
}

export default function BuildLibrary({ gameId, noteId, data, stats, initial, onChange, onClose, onOpenNote, finalFocusRef }) {
  const { noteSession } = useTabState();
  const apiBase = useApiBase();
  const phone = useMediaQuery('(max-width: 720px)');
  const id = useId();
  const locked = isNoteLocked(noteId);
  const [note, setNote] = useState({ status: 'loading' }); // { status, title, content }
  const [kind, setKind] = useState(initial?.kind === 'items' ? 'items' : 'skills');
  const [groupKey, setGroupKey] = useState(() => nameKey(initial?.group));
  const [query, setQuery] = useState('');
  const [statKey, setStatKey] = useState('');
  const [fill, setFill] = useState('');
  const [limit, setLimit] = useState(PAGE);
  // null | { mode: 'add', prefill } | { mode: 'edit', entry }
  const [view, setView] = useState(() => (initial?.name !== undefined && !locked
    ? { mode: 'add', prefill: { name: initial.name.slice(0, LIMITS[`${KIND[initial.kind ?? 'skills']}Name`]), group: initial.group ?? '' } }
    : null));
  const [form, setForm] = useState({ ...EMPTY, ...view?.prefill });
  const [cursor, setCursor] = useState(null);
  const [checked, setChecked] = useState(null); // Set of ids, null outside select mode
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [confirm, setConfirm] = useState(null); // { title, text, action, run }
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [naming, setNaming] = useState(null); // the note's name being typed, or null
  const [nameError, setNameError] = useState('');
  const renameRef = useRef(null);
  const running = useRef(false);
  const rangeFrom = useRef(null); // where a Shift-click selects from
  const nameWanted = useRef(false);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const nameRef = useRef(null);
  const modsRef = useRef(null);
  const dialogRef = useRef(null);

  const load = useCallback(async () => {
    setNote({ status: 'loading' });
    try {
      // What the Notes tab still holds belongs in what is shown here.
      if (!await settleNote({ api: api.noteFiles, session: noteSession, noteId })) {
        setNote({ status: 'unsaved' });
        return;
      }
      const file = await api.noteFiles.get(noteId);
      setNote({ status: 'ok', title: file.title, content: file.content ?? '' });
      noteCache.load(gameId, noteId);
    } catch (err) {
      setNote({ status: err?.status === 404 ? 'missing' : 'error' });
    }
  }, [gameId, noteId, noteSession]);
  useEffect(() => { load(); }, [load]);

  const catalog = useMemo(() => (note.content === undefined ? NOTHING : readCatalog(note.content)), [note.content]);
  const entries = catalog[kind];
  const names = kind === 'skills' ? catalog.groups : catalog.types;
  const sorted = useMemo(() => [...names].sort(byName), [names]);
  const attributes = useMemo(
    () => chipStats(stats, new Map(catalog.attributes.map((a) => [nameKey(a.name), a]))),
    [stats, catalog],
  );

  // What the open build has, to badge it.
  const inBuild = useMemo(() => new Set(kind === 'skills'
    ? sectionsOfType(data, 'skills').flatMap((s) => s.nodes).filter((n) => n.name).map((n) => entryId('skill', n.name))
    : sectionsOfType(data, 'equipment').flatMap((s) => s.slots).filter((s) => s.item).map((s) => entryId('item', s.item, s.type))),
  [data, kind]);
  const slotTypes = useMemo(() => new Set(sectionsOfType(data, 'equipment').flatMap((s) => s.slots).map((s) => nameKey(s.type))), [data]);

  const counts = new Map();
  for (const e of entries) counts.set(nameKey(e.group), (counts.get(nameKey(e.group)) ?? 0) + 1);
  const rail = [
    { key: '', label: `All ${kind}`, count: entries.length },
    ...(kind === 'skills' && counts.get('') ? [{ key: UNGROUPED, label: 'Ungrouped', count: counts.get('') }] : []),
    ...sorted.map((name) => ({
      key: nameKey(name), label: name, count: counts.get(nameKey(name)) ?? 0,
      inBuild: kind === 'items' && slotTypes.has(nameKey(name)),
    })),
  ];
  const activeGroup = rail.some((g) => g.key === groupKey) ? groupKey : '';
  const offered = facets(entries, [], attributes);
  const stat = offered.stats.find((s) => nameKey(s.name) === statKey) ?? null;
  const pool = activeGroup === UNGROUPED ? entries.filter((e) => !e.group)
    : activeGroup ? entries.filter((e) => nameKey(e.group) === activeGroup) : entries;
  const matches = searchEntries(pool, { query, fill: offered.fills.includes(fill) ? fill : '', stat });
  const shown = matches.slice(0, limit);
  const picked = checked ? entries.filter((e) => checked.has(e.id)) : [];
  const onScreen = new Set(checked ? matches.map((e) => e.id) : []);

  const original = view?.mode === 'add' ? { ...EMPTY, ...view.prefill } : view ? formOf(view.entry) : EMPTY;
  const dirty = Boolean(view) && Object.keys(EMPTY).some((key) => form[key] !== original[key]);
  const discard = () => !dirty || window.confirm('Discard your unsaved changes?');

  // The group a new entry starts in: the one in view, else one the build uses.
  const defaultGroup = () => {
    const current = rail.find((g) => g.key === activeGroup && g.key !== '' && g.key !== UNGROUPED);
    if (current) return current.label;
    return kind === 'items' ? (sorted.find((t) => slotTypes.has(nameKey(t))) ?? sorted[0] ?? '') : '';
  };
  const show = (next) => {
    setView(next);
    setForm(next?.mode === 'edit' ? formOf(next.entry) : { ...EMPTY, ...next?.prefill });
    setError('');
  };
  const blank = (prefill) => {
    nameWanted.current = true;
    show({ mode: 'add', prefill: { ...prefill, group: prefill?.group ?? defaultGroup() } });
  };
  const startNew = (prefill) => {
    if (locked || note.status !== 'ok' || !discard()) return;
    blank(prefill);
  };
  const openEntry = (entry) => {
    if (view?.mode === 'edit' && view.entry.id === entry.id) return true;
    if (!discard()) return false;
    show({ mode: 'edit', entry });
    return true;
  };

  // The name field, once its pane is there.
  useEffect(() => {
    if (!nameWanted.current || !nameRef.current) return;
    nameWanted.current = false;
    nameRef.current.focus();
  });
  // What held the focus may be gone (a closed view, a button while saving). The
  // dialog takes it back, or Escape and the shortcuts would no longer arrive.
  useEffect(() => {
    if (!confirm && document.activeElement === document.body) dialogRef.current?.focus({ preventScroll: true });
  });
  // Where to start, once the note has arrived.
  const started = useRef(false);
  useEffect(() => {
    if (note.status !== 'ok' || started.current) return;
    started.current = true;
    if (view?.mode === 'add') {
      if (!view.prefill.group && kind === 'items') show({ mode: 'add', prefill: { ...view.prefill, group: defaultGroup() } });
      nameWanted.current = true;
      return;
    }
    const entry = initial?.select && pool.find((e) => nameKey(e.name) === nameKey(initial.select));
    if (entry) {
      setCursor(entry.id);
      if (!phone) show({ mode: 'edit', entry });
    }
    // Not on a phone: its keyboard would cover half of what there is to browse.
    if (!phone) requestAnimationFrame(() => searchRef.current?.focus());
  }, [note.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  // One write of the note, whatever the number of changes: all or nothing.
  const write = async (changes) => {
    if (running.current || locked) return null;
    running.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const out = await writeNote({
        api: api.noteFiles, session: noteSession, noteId, change: (content) => applyChanges(content, changes),
      });
      if (out.content !== undefined) setNote((n) => ({ ...n, content: out.content }));
      if (out.error) {
        setError(out.error);
        if (out.content !== undefined) noteCache.load(gameId, noteId);
      }
      return out;
    } catch (err) {
      setError(`Could not save: ${err.message}`);
      return null;
    } finally {
      running.current = false;
      setSaving(false);
    }
  };

  const save = async (andNew = false) => {
    if (!view || locked || running.current) return;
    if (view.mode === 'edit' && !dirty) {
      if (andNew) blank({ group: form.group });
      return;
    }
    const one = KIND[kind];
    const fields = fieldsOf(form);
    const problem = entryProblem(one, fields);
    if (problem) {
      setError(problem);
      return;
    }
    // Only what was changed is written, so what changed elsewhere stays.
    const altered = Object.fromEntries(Object.keys(EMPTY).filter((k) => form[k] !== original[k]).map((k) => [k, fields[k]]));
    const out = await write([view.mode === 'add' ? { kind: one, add: fields } : { ref: view.entry, fields: altered }]);
    if (!out) return;
    if (out.error) {
      if (out.conflict && view.mode === 'edit' && out.content !== undefined) {
        const now = readCatalog(out.content)[kind].find((e) => e.id === view.entry.id);
        show(now ? { mode: 'edit', entry: now } : null);
        setError(now ? `${out.error} The form now shows the current version.` : out.error);
      }
      return;
    }
    const group = view.mode === 'add' || 'group' in altered ? fields.group : view.entry.group;
    const savedId = entryId(one, fields.name, group);
    const saved = readCatalog(out.content)[kind].find((e) => e.id === savedId);
    const before = view.mode === 'edit' ? view.entry : null;
    if (before && saved && saved.name !== before.name) {
      if (one === 'skill' && skillUses(data, before.name).length) {
        onChange((d) => renameSkillPicks(d, before.name, saved.name));
      } else if (one === 'item' && nameKey(saved.group) === nameKey(before.group) && itemUses(data, before.group, before.name).length) {
        onChange((d) => renameItemPicks(d, before.group, before.name, saved.name));
      }
    }
    if (saved) setCursor(saved.id);
    if (andNew) blank({ group: saved?.group ?? group });
    else show(saved ? { mode: 'edit', entry: saved } : null);
  };

  const duplicate = () => {
    if (locked || !discard()) return;
    const copy = formOf(view.entry);
    nameWanted.current = true;
    show({ mode: 'add', prefill: { ...copy, name: `${copy.name.slice(0, LIMITS[`${KIND[kind]}Name`] - 7)} (copy)` } });
  };

  const usedBy = (entry) => (entry.kind === 'skill' ? skillUses(data, entry.name) : itemUses(data, entry.group, entry.name));
  const where = (entry) => usedBy(entry).map((u) => `“${u.title}”`).join(', ');

  const remove = () => {
    const { entry } = view;
    setConfirm({
      title: `Delete “${entry.name}”?`,
      text: `${usedBy(entry).length ? `This build uses it in ${where(entry)}. Those keep the name and will show it as missing.`
        : 'This build does not use it.'} Other builds with this data note may use it too.`,
      action: 'Delete',
      run: async () => {
        const out = await write([{ ref: entry, remove: true }]);
        if (out && !out.error) show(null);
      },
    });
  };

  // The same change for every ticked entry.
  const bulk = async (change, done) => {
    const count = picked.length;
    const out = await write(picked.map(change));
    if (!out || out.error) return;
    show(null);
    setChecked(null);
    setNotice(`${done} ${plural(count, KIND[kind])}.`);
  };
  const usedCount = () => picked.filter((e) => inBuild.has(e.id)).length;
  const moveAll = (group) => {
    if (!discard()) return;
    const run = () => bulk((ref) => ({ ref, fields: { group } }), group ? `Moved to “${group}”:` : 'Removed the group from');
    // A slot only holds items of its own type.
    if (kind === 'items' && usedCount()) {
      setConfirm({
        title: 'Move equipped items?',
        text: `This build has ${usedCount()} of them equipped. Those slots keep the names and will show them as missing.`,
        action: 'Move',
        run,
      });
    } else run();
  };
  const colourAll = (value) => {
    if (discard()) bulk((ref) => ({ ref, fields: { fill: value } }), 'Set the colour of');
  };
  const removeAll = () => {
    if (!discard()) return;
    setConfirm({
      title: `Delete ${plural(picked.length, KIND[kind])}?`,
      text: `${usedCount() ? `This build uses ${usedCount()} of them; those will show as missing.` : 'This build uses none of them.'} `
        + 'Other builds with this data note may use them too.',
      action: `Delete ${picked.length}`,
      run: () => bulk((ref) => ({ ref, remove: true }), 'Deleted'),
    });
  };

  const importAll = async (changes, { added, changed }) => {
    const out = await write(changes);
    if (!out) return;
    if (out.error) {
      if (out.conflict) setError(`${out.error} The preview now shows the current note.`);
      return;
    }
    show(null);
    setPasted('');
    setImporting(false);
    setNotice(`Imported: ${added} added, ${changed} changed.`);
  };

  const switchKind = (next) => {
    if (next === kind || !discard()) return;
    setKind(next);
    setGroupKey('');
    setStatKey('');
    setFill('');
    setLimit(PAGE);
    setCursor(null);
    setChecked(null);
    setNotice('');
    show(null);
  };
  // A changed filter starts again at the top.
  const narrow = (set, value) => {
    set(value);
    setLimit(PAGE);
    listRef.current?.parentElement?.scrollTo(0, 0);
  };

  const toggle = (entry, from) => {
    const start = shown.findIndex((e) => e.id === from);
    const end = shown.findIndex((e) => e.id === entry.id);
    setChecked((current) => {
      const next = new Set(current ?? []);
      if (start >= 0) shown.slice(Math.min(start, end), Math.max(start, end) + 1).forEach((e) => next.add(e.id));
      else if (next.has(entry.id)) next.delete(entry.id);
      else next.add(entry.id);
      return next;
    });
    rangeFrom.current = entry.id;
  };
  const onRow = (entry, e) => {
    const from = e.shiftKey ? rangeFrom.current ?? (view?.mode === 'edit' ? view.entry.id : null) : null;
    setCursor(entry.id);
    if (checked || e.shiftKey || e.ctrlKey || e.metaKey) toggle(entry, from);
    else openEntry(entry);
  };

  // Arrows in the search field and the list; j, k and Space in the list only.
  const onListKey = (e) => {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const inList = e.target === listRef.current;
    const at = shown.findIndex((x) => x.id === cursor);
    const down = e.key === 'ArrowDown' || (inList && e.key === 'j');
    const up = e.key === 'ArrowUp' || (inList && e.key === 'k');
    if (down || up) {
      e.preventDefault();
      const entry = shown[down ? Math.min(shown.length - 1, at + 1) : Math.max(0, at - 1)];
      // The pane beside the list follows the highlight.
      if (!entry || (!checked && !phone && !openEntry(entry))) return;
      setCursor(entry.id);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const entry = shown[Math.max(0, at)];
      if (!entry) return;
      setCursor(entry.id);
      if (checked) toggle(entry);
      else if (openEntry(entry)) {
        nameWanted.current = true;
        if (nameRef.current) nameRef.current.focus();
      }
    } else if (inList && e.key === ' ' && checked && shown[at]) {
      e.preventDefault();
      toggle(shown[at]);
    }
  };

  const endRename = () => {
    setNaming(null);
    setNameError('');
    setTimeout(() => renameRef.current?.focus({ preventScroll: true }));
  };
  const rename = async () => {
    if (running.current || naming === null) return;
    const title = naming.trim();
    if (!title) {
      setNameError('Give the note a name.');
      return;
    }
    if (title === note.title) {
      endRename();
      return;
    }
    if (isNoteLocked(noteId)) {
      setNameError(NOTE_LOCKED);
      return;
    }
    running.current = true;
    setSaving(true);
    setNameError('');
    try {
      // The title alone, so the text stays as it is, here or unsaved in the Notes
      // tab. The save is announced: the note list and the Notes tab follow it.
      const out = await api.noteFiles.save(noteId, { title });
      setNote((n) => ({ ...n, title: out.title }));
      endRename();
    } catch (err) {
      setNameError(err?.status === 404 ? 'The note was deleted, so it can’t be renamed.' : `Could not rename: ${err.message}`);
    } finally {
      running.current = false;
      setSaving(false);
    }
  };
  const onNameKey = (e) => {
    if (e.nativeEvent.isComposing) return;
    const command = e.ctrlKey || e.metaKey;
    if (e.key !== 'Enter' && e.key !== 'Escape' && !(command && e.key.toLowerCase() === 's')) return;
    // Not the dialog's Escape, nor the entry's save.
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') { if (!running.current) endRename(); } else rename();
  };

  const close = () => { if (!running.current && discard()) onClose(); };
  const back = () => { if (discard()) show(null); };
  const openImport = () => { if (discard()) { show(null); setImporting(true); } };
  const openNew = () => { setImporting(false); startNew(); };
  const escape = () => {
    if (running.current) return;
    if (naming !== null) endRename();
    else if (importing) {
      setImporting(false);
      setError('');
    } else if (phone && view) back();
    else if (checked) setChecked(null);
    else close();
  };
  const onKeyDown = (e) => {
    if (importing || e.nativeEvent.isComposing) return;
    const command = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (command && (key === 's' || (key === 'enter' && e.shiftKey))) {
      e.preventDefault();
      e.stopPropagation();
      save(key === 'enter');
    } else if (command && key === 'k') {
      e.preventDefault();
      searchRef.current?.focus();
    } else if (command || e.altKey || e.target.closest('input, textarea, select')) {
      // Typing.
    } else if (key === '/') {
      e.preventDefault();
      searchRef.current?.focus();
    } else if (key === 'n') {
      e.preventDefault();
      startNew();
    }
  };

  const chips = [
    ...offered.fills.map((value) => ({
      key: `fill:${value}`, label: fillName(value), fill: value, pressed: fill === value,
      toggle: () => narrow(setFill, fill === value ? '' : value),
    })),
    ...offered.stats.map((s) => ({
      key: `stat:${nameKey(s.name)}`, label: s.name, pressed: stat === s,
      toggle: () => narrow(setStatKey, stat === s ? '' : nameKey(s.name)),
    })),
  ];
  const icon = kind === 'items' ? (entry) => (entry.icon ? (
    <img className="note-icon build-item-icon" src={entry.icon.startsWith('/') ? `${apiBase}${entry.icon}` : entry.icon}
      alt="" loading="lazy" referrerPolicy="no-referrer" />
  ) : null) : undefined;

  const uses = view?.mode === 'edit' ? usedBy(view.entry) : [];
  const renamed = view?.mode === 'edit' && form.name.trim() !== '' && nameKey(form.name) !== nameKey(view.entry.name);
  const retyped = view?.mode === 'edit' && kind === 'items' && nameKey(form.group) !== nameKey(view.entry.group);
  const hint = view?.mode !== 'edit' ? ''
    : [
      uses.length ? `Used in this build, in ${where(view.entry)}.` : 'Not used in this build.',
      retyped && uses.length && 'Its slots are of the old type and will show it as missing.',
      renamed && !retyped && uses.length && 'Renaming updates this build’s picks.',
      (renamed || retyped) && 'Other builds with this data note are not changed.',
    ].filter(Boolean).join(' ');

  const strip = (
    <LibraryRail groups={rail} active={activeGroup} strip={phone} noun={kind === 'skills' ? 'Group' : 'Slot type'}
      disabled={locked} onPick={(key) => narrow(setGroupKey, key)}
      onAdd={(name) => {
        const problem = entryProblem(KIND[kind], { name: 'x', group: name });
        if (!problem) startNew({ group: name });
        return problem;
      }} />
  );

  const editor = view && (
    <LibraryEditor key={view.mode === 'edit' ? view.entry.id : 'new'} kind={KIND[kind]} mode={view.mode} form={form}
      onForm={(next) => { setForm(next); setError(''); }} groups={sorted} attributes={attributes} stats={stats}
      apiBase={apiBase} locked={locked} saving={saving} dirty={dirty} error={error} hint={hint} nameRef={nameRef}
      modsRef={modsRef} onSave={() => save(false)} onSaveNew={() => save(true)} onDuplicate={duplicate}
      onDelete={remove} onBack={phone ? back : undefined} />
  );

  const browse = () => (
    <div className="build-library-body">
      {!phone && strip}
      <div className="build-library-list">
        {phone && strip}
        <div className="build-library-tools">
          <div className="build-row">
            <Input ref={searchRef} size="sm" className="build-field" aria-label={`Search ${kind}`}
              placeholder="Search name, group, colour or stat" value={query} autoComplete="off" autoCapitalize="off"
              spellCheck={false} onKeyDown={onListKey} onChange={(e) => narrow(setQuery, e.target.value)} />
            <Button size="sm" variant={checked ? 'primary' : 'secondary'} flexShrink={0} aria-pressed={Boolean(checked)}
              onClick={() => { setChecked(checked ? null : new Set()); rangeFrom.current = null; }}>
              Select
            </Button>
          </div>
          <FilterChips label="Colour and attribute" chips={chips} />
          <div className="build-row build-wrap build-muted">
            <span className="tabular-nums">Showing {shown.length} of {matches.length}</span>
            {checked && matches.length > 0 && (
              <Button size="xs" variant="ghost" onClick={() => setChecked(new Set([...checked, ...matches.map((e) => e.id)]))}>
                Select all {matches.length}
              </Button>
            )}
            <span role="status" className="build-push">{notice}</span>
          </div>
          {error && !view && <div className="build-warning" role="alert"><FiAlertTriangle size={12} aria-hidden="true" />{error}</div>}
        </div>
        <div className="build-library-scroll">
          <LibraryRows listRef={listRef} id={`${id}-row`} rows={shown} cursor={cursor}
            open={view?.mode === 'edit' ? view.entry.id : null} checked={checked} inBuild={inBuild} stats={stats}
            icon={icon} label={kind === 'skills' ? 'Skills' : 'Items'} showGroup={!activeGroup} onRow={onRow}
            onKeyDown={onListKey} />
          {matches.length === 0 && (
            <div className="build-catalog-empty">
              <span className="build-muted">{entries.length ? `No ${kind} match.` : `The note lists no ${kind} yet.`}</span>
              {query.trim() && !locked && (
                <Button size="xs" variant="secondary" maxW="100%" onClick={() => startNew({ name: query.trim() })}>
                  <span className="build-catalog-clip">+ Create “{query.trim()}”</span>
                </Button>
              )}
            </div>
          )}
          {matches.length > shown.length && (
            <div className="build-catalog-empty">
              <Button size="xs" variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                Show more ({matches.length - shown.length} left)
              </Button>
            </div>
          )}
        </div>
        {picked.length > 0 && (
          <BulkBar key={kind} kind={kind} count={picked.length} hidden={picked.filter((e) => !onScreen.has(e.id)).length}
            groups={sorted} disabled={locked || saving} onMove={moveAll} onColour={colourAll} onDelete={removeAll}
            onClear={() => setChecked(null)} />
        )}
      </div>
      {phone ? editor && <div className="build-library-edit over">{editor}</div> : (
        <div className="build-library-edit">
          {editor || <div className="build-library-none build-muted">Choose an entry, or press N for a new one.</div>}
        </div>
      )}
    </div>
  );

  return (
    <>
      <Modal isOpen onClose={close} closeOnEsc={false} onEsc={escape} closeOnOverlayClick={!view && !pasted && naming === null}
        size={phone ? 'full' : 'md'} finalFocusRef={finalFocusRef}>
        <ModalOverlay />
        <ModalContent ref={dialogRef} className="build-library" onKeyDown={onKeyDown}
          // The panes scroll, never the dialog.
          {...(phone ? { h: '100dvh', minH: 0, maxH: '100dvh', my: 0 } : { w: '94vw', maxW: '1320px', h: '90vh', my: '5vh' })}>
          <div className="build-library-head">
            <ModalHeader fontSize="sm" px={0} py={2.5}>
              Build Library
              {note.status === 'ok' && naming === null && <span className="build-muted"> · {note.title}</span>}
            </ModalHeader>
            {note.status === 'ok' && (naming === null ? (
              <IconButton ref={renameRef} size="xs" variant="ghost" icon={<FiEdit2 size={12} />} isDisabled={locked || saving}
                aria-label="Rename data note" title={locked ? NOTE_LOCKED : 'Rename data note'}
                onClick={() => { setNameError(''); setNaming(note.title); }} />
            ) : (
              <>
                <Input size="sm" className="build-field" autoFocus value={naming} maxLength={200} aria-label="Data note name"
                  aria-invalid={Boolean(nameError)} isReadOnly={saving} autoComplete="off" onKeyDown={onNameKey}
                  onFocus={(e) => e.target.select()} onChange={(e) => { setNaming(e.target.value); setNameError(''); }} />
                <IconButton size="sm" variant="secondary" icon={<FiCheck size={14} />} isLoading={saving}
                  aria-label="Save name" title="Save name" onClick={rename} />
                <IconButton size="sm" variant="ghost" icon={<FiX size={14} />} isDisabled={saving}
                  aria-label="Cancel renaming" title="Cancel renaming" onClick={endRename} />
              </>
            ))}
          </div>
          <ModalCloseButton isDisabled={saving} />
          {nameError && (
            <div className="build-warning build-library-banner" role="alert">
              <FiAlertTriangle size={12} aria-hidden="true" />{nameError}
            </div>
          )}
          {note.status === 'ok' && (
            <div className="build-library-bar">
              <div className="build-row" role="group" aria-label="Catalog">
                {['skills', 'items'].map((k) => (
                  <Button key={k} size="sm" variant={kind === k ? 'primary' : 'ghost'} aria-pressed={kind === k}
                    onClick={() => { setImporting(false); switchKind(k); }}>
                    {k === 'skills' ? 'Skills' : 'Items'} ({catalog[k].length})
                  </Button>
                ))}
              </div>
              {phone ? (
                <IconButton size="sm" variant={importing ? 'primary' : 'secondary'} className="build-push" aria-pressed={importing}
                  icon={<FiClipboard size={15} />} aria-label="Paste import" title="Paste import" onClick={openImport} />
              ) : (
                <Button size="sm" variant={importing ? 'primary' : 'secondary'} className="build-push" aria-pressed={importing}
                  leftIcon={<FiClipboard size={13} />} onClick={openImport}>
                  Paste import…
                </Button>
              )}
              {onOpenNote && (
                <Tooltip label="Open in Notes" hasArrow placement="bottom" openDelay={300}>
                  <IconButton size="sm" variant="ghost" icon={<FiExternalLink size={13} />} aria-label="Open in Notes"
                    onClick={() => { if (discard()) onOpenNote(); }} />
                </Tooltip>
              )}
              {phone ? (
                <IconButton size="sm" variant="secondary" icon={<FiPlus size={15} />} isDisabled={locked}
                  aria-label={`New ${KIND[kind]}`} title={`New ${KIND[kind]}`} onClick={openNew} />
              ) : (
                <Button size="sm" variant="secondary" leftIcon={<FiPlus size={13} />} isDisabled={locked} onClick={openNew}>
                  New {KIND[kind]}
                </Button>
              )}
            </div>
          )}
          {locked && <div className="build-warning build-library-banner"><FiAlertTriangle size={12} aria-hidden="true" />{NOTE_LOCKED}</div>}
          {note.status === 'loading' && <div className="build-library-none"><Spinner size="sm" style={{ color: 'var(--color-accent)' }} /></div>}
          {!['loading', 'ok'].includes(note.status) && (
            <div className="build-library-none">
              <div className="build-warning" role="alert">
                <FiAlertTriangle size={12} aria-hidden="true" />
                {note.status === 'unsaved' ? 'The Notes tab has changes to this note that could not be saved. Open it there first.'
                  : note.status === 'missing' ? 'The build data note is missing or was deleted.' : 'Could not load the note.'}
              </div>
              {note.status !== 'missing' && <Button size="xs" variant="secondary" onClick={load}>Retry</Button>}
            </div>
          )}
          {note.status === 'ok' && (importing ? (
            <LibraryImport content={note.content} text={pasted} onText={(value) => { setPasted(value); setError(''); }}
              stats={stats} locked={locked} saving={saving} error={error} onApply={importAll}
              onBack={() => { setImporting(false); setError(''); }} />
          ) : browse())}
        </ModalContent>
      </Modal>
      {confirm && (
        <Confirm title={confirm.title} action={confirm.action} onCancel={() => setConfirm(null)}
          onConfirm={() => { setConfirm(null); confirm.run(); }}>
          {confirm.text}
        </Confirm>
      )}
    </>
  );
}
