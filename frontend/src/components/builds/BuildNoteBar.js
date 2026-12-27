'use client';

// The build data note: the note of this game that lists attributes, items and
// skills. Choose one, open it, or create one from what the build has. Existing
// notes are never written to.

import { useCallback, useEffect, useState } from 'react';
import { Flex, IconButton, Select, Tooltip, useToast } from '@chakra-ui/react';
import { FiAlertTriangle, FiExternalLink, FiFilePlus, FiFileText } from 'react-icons/fi';
import { api } from '@/utils/api';
import { loadGameFiles } from '@/utils/gameFiles.mjs';
import { ptSidebarLabel } from '@/utils/playthroughs';
import {
  linkToNote, nameKey, parseBuildNote, sectionsOfType, seedBuildNote, setNote, slotTypes,
} from '@/utils/buildCalc.mjs';

export default function BuildNoteBar({ gameId, ptId, data, note, onChange, notesApi }) {
  const toast = useToast();
  const [files, setFiles] = useState(null); // { pts, byPt }
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => loadGameFiles(api, gameId, null, api.noteFiles.list), [gameId]);
  useEffect(() => {
    let alive = true;
    load().then((res) => { if (alive) setFiles(res); }, () => {});
    return () => { alive = false; };
  }, [load]);

  const { noteId } = data;
  const all = files ? Object.values(files.byPt).flat() : [];
  const lacking = note?.status === 'ok'
    ? [...new Set(sectionsOfType(data, 'equipment').flatMap(slotTypes))].filter((t) => !note.catalog.types.has(nameKey(t)))
    : [];

  const create = async () => {
    setBusy(true);
    try {
      const fresh = await load();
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
      setFiles(await load());
      toast({ title: `Created the note “${title}”`, status: 'success', duration: 3000 });
    } catch (err) {
      toast({ title: 'Could not create the build data note', description: err.message, status: 'error', duration: 5000 });
    } finally {
      setBusy(false);
    }
  };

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
    </div>
  );
}
