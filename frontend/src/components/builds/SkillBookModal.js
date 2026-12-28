'use client';

// Add, change and delete the "# Skills" entries of the build data note. It writes
// the note itself, only the entry touched (noteSkills.mjs), and never over newer
// text (noteWrite.mjs). The one place a build writes to an existing note.
//   onChange       edits the build: a rename carries its picks along
//   finalFocusRef  where the focus returns

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, FormControl, FormLabel, IconButton, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter,
  ModalHeader, ModalOverlay, Select, Spinner, Text, Textarea, Tooltip, VStack,
} from '@chakra-ui/react';
import { FiAlertTriangle, FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi';
import ModList from '@/components/builds/ModList';
import { fillName, fillStyle } from '@/components/builds/FillPicker';
import { useTabState } from '@/context/TabStateContext';
import { api } from '@/utils/api';
import { noteCache } from '@/utils/builds';
import {
  COLOR_FILLS, ELEMENT_FILLS, nameKey, parseModifiers, renameSkillPicks, skillUses,
} from '@/utils/buildCalc.mjs';
import {
  SKILL_LIMITS, addNoteSkill, listNoteSkills, removeNoteSkill, skillProblem, updateNoteSkill,
} from '@/utils/noteSkills.mjs';
import { NOTE_LOCKED, isNoteLocked, settleNote, writeNote } from '@/utils/noteWrite.mjs';

const EMPTY = { name: '', max: '1', fill: '', modsText: '', description: '' };
const formOf = (skill) => ({
  name: skill.name, max: String(skill.max), fill: skill.fill, modsText: skill.modsText, description: skill.description,
});
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const usesText = (uses) => uses.map((u) => `“${u.title}” (${[
  u.slots && plural(u.slots, 'slot'), u.nodes && plural(u.nodes, 'skill'),
].filter(Boolean).join(', ')})`).join(', ');

const Label = ({ children }) => (
  <FormLabel fontSize="xs" mb={1} style={{ color: 'var(--color-text-secondary)' }}>{children}</FormLabel>
);
const Warning = ({ children }) => (
  <div className="build-warning" role="alert"><FiAlertTriangle size={12} aria-hidden="true" />{children}</div>
);
const Dot = ({ fill }) => <span className="build-swatch build-book-dot" style={fillStyle(fill)} aria-hidden="true" />;

export default function SkillBookModal({ gameId, noteId, data, stats, onChange, onClose, finalFocusRef }) {
  const { noteSession } = useTabState();
  const [note, setNote] = useState({ status: 'loading' }); // { status, title, content }
  const [view, setView] = useState(null); // null (the list) | { mode: 'add' | 'edit' | 'delete', skill? }
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const running = useRef(false);
  const locked = isNoteLocked(noteId);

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

  const skills = useMemo(() => (note.content === undefined ? [] : listNoteSkills(note.content)), [note.content]);
  const fields = { ...form, max: Number(form.max) };
  const original = view?.mode === 'add' ? EMPTY : view?.skill ? formOf(view.skill) : null;
  const dirty = view !== null && view.mode !== 'delete'
    && Object.keys(EMPTY).some((key) => form[key] !== original[key]);
  const uses = view?.skill ? skillUses(data, view.skill.name) : [];
  const renamed = view?.mode === 'edit' && form.name.trim() !== '' && nameKey(form.name) !== nameKey(view.skill.name);
  const { mods, rest } = parseModifiers(form.modsText);

  const show = (next) => {
    setView(next);
    setForm(next?.skill ? formOf(next.skill) : EMPTY);
    setError('');
  };
  const discard = () => !dirty || window.confirm('Discard your changes to this skill?');
  const back = () => { if (discard()) show(null); };
  const close = () => { if (!saving && discard()) onClose(); };

  const write = async (change) => {
    if (running.current) return null;
    running.current = true;
    setSaving(true);
    setError('');
    try {
      const out = await writeNote({ api: api.noteFiles, session: noteSession, noteId, change });
      if (out.content !== undefined) setNote((n) => ({ ...n, content: out.content }));
      if (!out.error) return out;
      setError(out.error);
      // The note has a newer version of the entry: show that one.
      if (out.conflict && view.skill && out.content !== undefined) {
        noteCache.load(gameId, noteId);
        const now = listNoteSkills(out.content).find((s) => nameKey(s.name) === nameKey(view.skill.name));
        setView(now ? { ...view, skill: now } : null);
        if (now) {
          setForm(formOf(now));
          setError(`${out.error} The form now shows the current version.`);
        }
      }
      return null;
    } catch (err) {
      setError(`Could not save: ${err.message}`);
      return null;
    } finally {
      running.current = false;
      setSaving(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const problem = skillProblem(fields);
    if (problem) { setError(problem); return; }
    const { mode, skill } = view;
    const done = await write((content) => (mode === 'add'
      ? addNoteSkill(content, fields) : updateNoteSkill(content, skill.name, skill.block, fields)));
    if (!done) return;
    if (mode === 'edit') {
      const to = fields.name.replace(/\s+/g, ' ').trim();
      if (to !== skill.name && skillUses(data, skill.name).length) onChange((d) => renameSkillPicks(d, skill.name, to));
    }
    show(null);
  };

  const remove = async () => {
    const { skill } = view;
    if (await write((content) => removeNoteSkill(content, skill.name, skill.block))) show(null);
  };

  const body = () => {
    if (note.status === 'loading') return <Spinner size="sm" style={{ color: 'var(--color-accent)' }} />;
    if (note.status !== 'ok') {
      return (
        <VStack align="start" spacing={2}>
          <Warning>
            {note.status === 'unsaved' ? 'The Notes tab has changes to this note that could not be saved. Open it there first.'
              : note.status === 'missing' ? 'The build data note is missing or was deleted.' : 'Could not load the note.'}
          </Warning>
          {note.status !== 'missing' && <Button size="xs" variant="secondary" onClick={load}>Retry</Button>}
        </VStack>
      );
    }
    if (view?.mode === 'delete') {
      return (
        <VStack align="stretch" spacing={2} fontSize="sm">
          <Text>Delete “{view.skill.name}” from the note?</Text>
          <Text>
            {uses.length ? `This build uses it in ${usesText(uses)}. Those keep the name and will show it as missing.`
              : 'This build does not use it.'}
            {' '}Other builds with this data note may use it too.
          </Text>
          {error && <Warning>{error}</Warning>}
        </VStack>
      );
    }
    if (view) {
      return (
        <VStack as="form" id="build-skill-form" onSubmit={submit} align="stretch" spacing={3}>
          <FormControl>
            <Label>Name</Label>
            <Input size="sm" className="build-field" value={form.name} maxLength={SKILL_LIMITS.name} autoFocus
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {renamed && (
              <div className="build-muted">
                {uses.length ? `This build’s picks in ${usesText(uses)} are renamed too. ` : ''}
                Other builds that use “{view.skill.name}” are not changed and will show it as missing.
              </div>
            )}
          </FormControl>
          <div className="build-row">
            <FormControl w="6rem" flexShrink={0}>
              <Label>Max rank</Label>
              <Input size="sm" className="build-field" inputMode="numeric" value={form.max}
                onChange={(e) => setForm({ ...form, max: e.target.value })} />
            </FormControl>
            <FormControl>
              <Label>Colour</Label>
              <div className="build-row">
                {form.fill && <Dot fill={form.fill} />}
                <Select size="sm" className="build-field" value={form.fill}
                  onChange={(e) => setForm({ ...form, fill: e.target.value })}>
                  <option value="">None</option>
                  <optgroup label="Colours">
                    {COLOR_FILLS.map((f) => <option key={f} value={f}>{fillName(f)}</option>)}
                  </optgroup>
                  <optgroup label="Elements">
                    {ELEMENT_FILLS.map((f) => <option key={f} value={f}>{fillName(f)}</option>)}
                  </optgroup>
                </Select>
              </div>
            </FormControl>
          </div>
          <FormControl>
            <Label>Modifiers per rank</Label>
            <Input size="sm" className="build-field" placeholder="Int +2, Crit % +1" value={form.modsText}
              maxLength={SKILL_LIMITS.modsText} onChange={(e) => setForm({ ...form, modsText: e.target.value })} />
            {(mods.length > 0 || rest.length > 0) && (
              <div className="build-mods"><ModList mods={mods} effects={rest} stats={stats} /></div>
            )}
          </FormControl>
          <FormControl>
            <Label>Description</Label>
            <Textarea size="sm" className="build-field" rows={4} value={form.description}
              maxLength={SKILL_LIMITS.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </FormControl>
          {error && <Warning>{error}</Warning>}
        </VStack>
      );
    }
    return (
      <VStack align="stretch" spacing={2}>
        {locked && <Warning>{NOTE_LOCKED}</Warning>}
        {error && <Warning>{error}</Warning>}
        {skills.length === 0 && <div className="build-muted">The note lists no skills yet.</div>}
        {skills.map((skill) => (
          <div key={nameKey(skill.name)} className="build-book-row">
            <div className="build-book-main">
              <div className="build-row">
                {skill.fill && <Dot fill={skill.fill} />}
                <span className="build-item-name">{skill.name}</span>
                <span className="build-muted tabular-nums">max {skill.max}</span>
                {skill.fill && <span className="build-muted">{fillName(skill.fill)}</span>}
              </div>
              <div className="build-mods"><ModList mods={skill.mods} effects={skill.effects} stats={stats} /></div>
            </div>
            <Tooltip label="Edit" hasArrow placement="top" openDelay={300}>
              <IconButton size="sm" variant="ghost" icon={<FiEdit2 size={13} />} isDisabled={locked}
                aria-label={`Edit ${skill.name}`} onClick={() => show({ mode: 'edit', skill })} />
            </Tooltip>
            <Tooltip label="Delete" hasArrow placement="top" openDelay={300}>
              <IconButton size="sm" variant="ghost" icon={<FiTrash2 size={13} />} isDisabled={locked}
                aria-label={`Delete ${skill.name}`} onClick={() => show({ mode: 'delete', skill })} />
            </Tooltip>
          </div>
        ))}
        <Button size="sm" variant="secondary" alignSelf="flex-start" leftIcon={<FiPlus size={13} />}
          isDisabled={locked} onClick={() => show({ mode: 'add' })}>
          New skill
        </Button>
      </VStack>
    );
  };

  const title = view?.mode === 'add' ? 'New skill' : view?.mode === 'edit' ? 'Edit skill'
    : view?.mode === 'delete' ? 'Delete skill' : 'Skills';
  return (
    <Modal isOpen onClose={close} size={{ base: 'full', sm: 'md' }} scrollBehavior="inside"
      closeOnOverlayClick={!view} finalFocusRef={finalFocusRef}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader fontSize="sm" pr={12}>
          {title}{note.status === 'ok' && <span className="build-muted"> · {note.title}</span>}
        </ModalHeader>
        <ModalCloseButton isDisabled={saving} />
        <ModalBody pb={view ? 2 : 4}>{body()}</ModalBody>
        {view && note.status === 'ok' && (
          <ModalFooter gap={2}>
            <Button size="sm" variant="ghost" onClick={back} isDisabled={saving}>Cancel</Button>
            {view.mode === 'delete'
              ? <Button size="sm" variant="danger" onClick={remove} isLoading={saving} isDisabled={locked}>Delete</Button>
              : (
                <Button size="sm" variant="primary" type="submit" form="build-skill-form" isLoading={saving}
                  isDisabled={locked}>
                  Save to note
                </Button>
              )}
          </ModalFooter>
        )}
      </ModalContent>
    </Modal>
  );
}
