'use client';

// The build data note: the note of this game that lists attributes, items and
// skills. Choose one, open it, create one from what the build has, or change its
// skills (SkillBookModal, the only thing here that writes to an existing note).

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Button, Flex, IconButton, Select, Tooltip, useToast } from '@chakra-ui/react';
import { FiAlertTriangle, FiEdit2, FiExternalLink, FiFilePlus, FiFileText } from 'react-icons/fi';
import { api } from '@/utils/api';
import { loadGameFiles } from '@/utils/gameFiles.mjs';
import { ptSidebarLabel } from '@/utils/playthroughs';
import {
  COLOR_FILLS, ELEMENT_FILLS, linkToNote, nameKey, parseBuildNote, sectionsOfType, seedBuildNote, setNote, slotTypes,
} from '@/utils/buildCalc.mjs';

const SkillBookModal = dynamic(() => import('@/components/builds/SkillBookModal'), { ssr: false });

const loadNotes = (gameId) => loadGameFiles(api, gameId, null, api.noteFiles.list);

/**
 * Make a new data note from what the build has, and choose it. `ptId` is where it
 * goes, else the game's first playthrough. No existing note is written to.
 */
export function useCreateBuildNote({ gameId, ptId, data, onChange, notesApi }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const create = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const fresh = await loadNotes(gameId);
      const pt = fresh.pts.find((p) => String(p.id) === String(ptId)) ?? fresh.pts[0];
      if (!pt) throw new Error('Add a playthrough first: notes belong to one.');
      const taken = new Set(Object.values(fresh.byPt).flat().map((f) => nameKey(f.title)));
      let title = 'Build data';
      for (let n = 2; taken.has(nameKey(title)); n += 1) title = `Build data ${n}`;
      const file = await api.noteFiles.create(pt.id, { title });
      const content = seedBuildNote(data);
      const saved = await api.noteFiles.save(file.id, { content });
      const catalog = parseBuildNote(content);
      onChange((d) => linkToNote(setNote(d, file.id), catalog));
      notesApi?.created(pt.id, { ...file, updated_at: saved.updated_at });
      toast({ title: `Created the note “${title}”`, status: 'success', duration: 3000 });
    } catch (err) {
      toast({ title: 'Could not create the build data note', description: err.message, status: 'error', duration: 5000 });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { create, busy };
}

export default function BuildNoteBar({ gameId, ptId, data, note, stats, onChange, notesApi }) {
  const [files, setFiles] = useState(null); // { pts, byPt }
  const [editing, setEditing] = useState(false); // the note's skills
  const { create, busy } = useCreateBuildNote({ gameId, ptId, data, onChange, notesApi });
  const load = useCallback(() => loadNotes(gameId), [gameId]);
  const { noteId } = data;
  // Again when the note changes: it may have just been created.
  useEffect(() => {
    let alive = true;
    load().then((res) => { if (alive) setFiles(res); }, () => {});
    return () => { alive = false; };
  }, [load, noteId]);

  const all = files ? Object.values(files.byPt).flat() : [];
  const lacking = note?.status === 'ok'
    ? [...new Set(sectionsOfType(data, 'equipment').flatMap(slotTypes))].filter((t) => !note.catalog.types.has(nameKey(t)))
    : [];

  const odd = note?.status === 'ok' ? [...note.catalog.skills.values()].filter((s) => s.unknownFill) : [];

  return (
    <div className="build-note-bar">
      <Flex align="center" gap={2} wrap="wrap">
        <FiFileText size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} aria-hidden="true" />
        <span className="build-muted" style={{ flexShrink: 0 }}>Data note</span>
        <Select size="xs" flex="1 1 160px" maxW="280px" className="build-field"
          aria-label="Build data note"
          value={noteId ?? ''}
          onChange={(e) => onChange((d) => setNote(d, Number(e.target.value) || null))}>
          <option value="">None</option>
          {noteId && files && !all.some((f) => f.id === noteId) && <option value={noteId}>Missing note</option>}
          {noteId && !files && <option value={noteId}>{note?.title ?? '…'}</option>}
          {(files?.pts ?? []).map((pt) => (
            <optgroup key={pt.id} label={ptSidebarLabel(pt, files.pts)}>
              {(files.byPt[pt.id] ?? []).map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
            </optgroup>
          ))}
        </Select>
        {note?.status === 'ok' && notesApi && (
          <Tooltip label="Open data note" hasArrow placement="top" openDelay={300}>
            <IconButton size="xs" variant="ghost" icon={<FiExternalLink size={13} />}
              aria-label="Open data note" title="Open data note"
              onClick={() => notesApi.open(noteId, note.ptId)} />
          </Tooltip>
        )}
        {note?.status === 'ok' && (
          <Button size="xs" variant="ghost" leftIcon={<FiEdit2 size={12} />} aria-haspopup="dialog"
            title="Add, change or delete skills in the data note" onClick={() => setEditing(true)}>
            Skills
          </Button>
        )}
        {(!noteId || note?.status === 'missing') && (
          <Tooltip label="Create build data note" hasArrow placement="top" openDelay={300}>
            <IconButton size="xs" variant="ghost" icon={<FiFilePlus size={13} />} isLoading={busy}
              aria-label="Create build data note" title="Create build data note"
              onClick={create} />
          </Tooltip>
        )}
      </Flex>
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
      {editing && noteId && (
        <SkillBookModal gameId={gameId} noteId={noteId} data={data} stats={stats} onChange={onChange}
          onClose={() => setEditing(false)} />
      )}
    </div>
  );
}
