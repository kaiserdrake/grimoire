'use client';

// The build data note: the note of this game that lists attributes, items and
// skills. Choose one, open it, create one from what the build has, or open the
// Build Library on it (the only thing that writes to an existing note). The
// controls render into `slot`, in the editor's header; the warnings stay here.

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { Button, Flex, IconButton, Select, Tooltip, useToast } from '@chakra-ui/react';
import { FiAlertTriangle, FiBookOpen, FiExternalLink, FiFilePlus, FiFileText, FiHelpCircle } from 'react-icons/fi';
import { api } from '@/utils/api';
import { loadGameFiles } from '@/utils/gameFiles.mjs';
import { ptSidebarLabel } from '@/utils/playthroughs';
import {
  COLOR_FILLS, ELEMENT_FILLS, linkToNote, nameKey, parseBuildNote, sectionsOfType, seedBuildNote, setNote, slotTypes,
} from '@/utils/buildCalc.mjs';

const NoteFormatModal = dynamic(() => import('@/components/builds/NoteFormatModal'), { ssr: false });

/**
 * Focus the button that opened a dialog, after the dialog is gone: inside the
 * full-screen editor, its focus trap would otherwise keep the focus for itself.
 */
export const giveFocusBack = (ref) => setTimeout(() => {
  if (ref.current?.isConnected) ref.current.focus({ preventScroll: true });
});

const loadNotes = (gameId) => loadGameFiles(api, gameId, null, api.noteFiles.list);

// Games with a note being made: the note bar and the skill picker ask separately.
const creating = new Set();

/**
 * Make a new data note from what the build has, and choose it. `ptId` is where it
 * goes, else the game's first playthrough. No existing note is written to.
 */
export function useCreateBuildNote({ gameId, ptId, data, onChange, notesApi }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (creating.has(gameId)) return;
    creating.add(gameId);
    setBusy(true);
    const from = data.noteId;
    try {
      const fresh = await loadNotes(gameId);
      const pt = fresh.pts.find((p) => String(p.id) === String(ptId)) ?? fresh.pts[0];
      if (!pt) throw new Error('Add a playthrough first: notes belong to one.');
      const taken = new Set(Object.values(fresh.byPt).flat().map((f) => nameKey(f.title)));
      let title = 'Build data';
      for (let n = 2; taken.has(nameKey(title)); n += 1) title = `Build data ${n}`;
      const file = await api.noteFiles.create(pt.id, { title });
      const content = seedBuildNote(data);
      const saved = await api.noteFiles.save(file.id, { content }).catch(async (err) => {
        await api.noteFiles.delete(file.id).catch(() => {}); // made a moment ago, still empty
        throw err;
      });
      const catalog = parseBuildNote(content);
      // Unless another note was chosen meanwhile.
      onChange((d) => (d.noteId === from ? linkToNote(setNote(d, file.id), catalog) : d));
      notesApi?.created(pt.id, { ...file, updated_at: saved.updated_at });
      toast({ title: `Created the note “${title}”`, status: 'success', duration: 3000 });
    } catch (err) {
      toast({ title: 'Could not create the build data note', description: err.message, status: 'error', duration: 5000 });
    } finally {
      creating.delete(gameId);
      setBusy(false);
    }
  };
  return { create, busy };
}

export default function BuildNoteBar({ gameId, ptId, data, note, onChange, notesApi, openLibrary, slot }) {
  const [files, setFiles] = useState(null); // { pts, byPt }
  const [help, setHelp] = useState(false); // the note's format
  const helpRef = useRef(null);
  const { create, busy } = useCreateBuildNote({ gameId, ptId, data, onChange, notesApi });
  const load = useCallback(() => loadNotes(gameId), [gameId]);
  const { noteId } = data;
  // Again when the note changes: it may have just been created, or renamed.
  useEffect(() => {
    let alive = true;
    load().then((res) => { if (alive) setFiles(res); }, () => {});
    return () => { alive = false; };
  }, [load, noteId, note?.title]);

  const all = files ? Object.values(files.byPt).flat() : [];
  const lacking = note?.status === 'ok'
    ? [...new Set(sectionsOfType(data, 'equipment').flatMap(slotTypes))].filter((t) => !note.catalog.types.has(nameKey(t)))
    : [];

  const odd = note?.status === 'ok' ? [...note.catalog.skills.values()].filter((s) => s.unknownFill) : [];

  const controls = (
    <Flex align="center" gap={1} minW={0} className="build-note-controls">
      <FiFileText size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} aria-hidden="true" />
      <span className="build-muted build-note-label" aria-hidden="true">Data note</span>
      <Select size="xs" className="build-field build-note-select"
        aria-label="Build data note" title="Build data note"
        value={busy ? 'new' : noteId ?? ''} aria-busy={busy}
        onChange={(e) => {
          if (busy) return;
          if (e.target.value === 'new') create();
          else onChange((d) => setNote(d, Number(e.target.value) || null));
        }}>
        <option value="">None</option>
        {noteId && files && !all.some((f) => f.id === noteId) && (
          // A note just made is chosen before the list has it.
          <option value={noteId}>{note?.status === 'missing' ? 'Missing note' : note?.title ?? '…'}</option>
        )}
        {noteId && !files && <option value={noteId}>{note?.title ?? '…'}</option>}
        {(files?.pts ?? []).map((pt) => (
          <optgroup key={pt.id} label={ptSidebarLabel(pt, files.pts)}>
            {(files.byPt[pt.id] ?? []).map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
          </optgroup>
        ))}
        <option value="new">{busy ? 'Creating…' : '+ New file'}</option>
      </Select>
      {note?.status === 'ok' && notesApi && (
        <Tooltip label="Open data note" hasArrow placement="bottom" openDelay={300}>
          <IconButton size="xs" variant="ghost" icon={<FiExternalLink size={13} />}
            aria-label="Open data note" title="Open data note"
            onClick={() => notesApi.open(noteId, note.ptId)} />
        </Tooltip>
      )}
      {note?.status === 'ok' && (
        <Button size="xs" variant="ghost" leftIcon={<FiBookOpen size={12} />} aria-haspopup="dialog"
          title="Find, edit and import the data note’s skills and items"
          onClick={(e) => openLibrary({ kind: 'skills' }, e.currentTarget)}>
          Library
        </Button>
      )}
      {(!noteId || note?.status === 'missing') && (
        <Tooltip label="Create build data note" hasArrow placement="bottom" openDelay={300}>
          <IconButton size="xs" variant="ghost" icon={<FiFilePlus size={13} />} isLoading={busy}
            aria-label="Create build data note" title="Create build data note"
            onClick={create} />
        </Tooltip>
      )}
      <Tooltip label="Data note format" hasArrow placement="bottom" openDelay={300}>
        <IconButton ref={helpRef} size="xs" variant="ghost" icon={<FiHelpCircle size={13} />} aria-haspopup="dialog"
          aria-label="Data note format help" title="Data note format" onClick={() => setHelp(true)} />
      </Tooltip>
    </Flex>
  );

  return (
    <>
      {slot && createPortal(controls, slot)}
      {(lacking.length > 0 || odd.length > 0) && (
        <div className="build-note-bar">
          {lacking.length > 0 && (
            <div className="build-warning">
              <FiAlertTriangle size={12} aria-hidden="true" />
              No heading in the note for: {lacking.join(', ')}. Add “## {lacking[0]}” under “# Items”.
            </div>
          )}
          {odd.length > 0 && (
            <div className="build-warning">
              <FiAlertTriangle size={12} aria-hidden="true" />
              Unknown colour in the note, ignored: {odd.map((s) => `${s.name} (${s.unknownFill})`).join(', ')}.
              Colours: {[...COLOR_FILLS, ...ELEMENT_FILLS].join(', ')}.
            </div>
          )}
        </div>
      )}
      {help && <NoteFormatModal finalFocusRef={helpRef} onClose={() => { setHelp(false); giveFocusBack(helpRef); }} />}
    </>
  );
}
