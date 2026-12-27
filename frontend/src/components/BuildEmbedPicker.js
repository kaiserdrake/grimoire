'use client';

// Modal-style picker for ```build blocks, used by the notes toolbar ("Insert
// build") and by an embed whose build is gone.
// onSelect(buildId, { openEditor }); `startCreating` opens at the new-build form.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, HStack, Spinner } from '@chakra-ui/react';
import { FiPlus, FiSliders } from 'react-icons/fi';
import NewBuildForm from '@/components/builds/NewBuildForm';
import { createBuild } from '@/components/builds/useBuild';
import { api } from '@/utils/api';

// Mouse presses must not move focus out of the note editor.
const keepFocus = (e) => e.preventDefault();

export default function BuildEmbedPicker({ gameId, startCreating = false, onSelect, onClose }) {
  const [creating, setCreating] = useState(startCreating);
  const [builds, setBuilds] = useState(null); // rows, or { error }
  useEffect(() => {
    let alive = true;
    api.builds.list(gameId).then((rows) => { if (alive) setBuilds(rows); }, (error) => { if (alive) setBuilds({ error }); });
    return () => { alive = false; };
  }, [gameId]);

  // A create that finishes after the picker was closed must not insert anything.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  // Focus stays in the note editor, so Escape is caught on the document, before
  // the editor sees it (there it would close the block and strand this picker).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  const create = async ({ openEditor, ...input }) => {
    const build = await createBuild(gameId, input);
    if (open.current) onSelect(build.id, { openEditor });
  };

  return createPortal(
    <div className="map-embed-picker-backdrop" onMouseDown={(e) => { e.preventDefault(); onClose(); }}>
      <div className="map-embed-picker" role="dialog" aria-label={creating ? 'New build' : 'Choose a build'}
        // The form fields are the things that must be able to take focus.
        onMouseDown={(e) => { if (!e.target.closest('input, label')) e.preventDefault(); e.stopPropagation(); }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}>
        {creating ? (
          <NewBuildForm offerEditor onCreate={create}
            onCancel={startCreating ? onClose : () => setCreating(false)} />
        ) : (
          <>
            <div className="map-embed-picker-list">
              {!builds && <Spinner size="sm" alignSelf="center" m={3} />}
              {builds?.error && <div className="map-embed-note">Could not load the builds.</div>}
              {Array.isArray(builds) && builds.length === 0 && <div className="map-embed-note">No builds yet.</div>}
              {Array.isArray(builds) && builds.map((b) => (
                <Button key={b.id} size="sm" variant="ghost" justifyContent="flex-start" flexShrink={0}
                  leftIcon={<FiSliders size={12} />} onMouseDown={keepFocus} onClick={() => onSelect(b.id, {})}>
                  <span className="build-ellipsis">{b.name}</span>
                  {b.subtitle && <span className="build-muted build-ellipsis">&nbsp;· {b.subtitle}</span>}
                </Button>
              ))}
            </div>
            <HStack justify="space-between" mt={2}>
              <Button size="xs" variant="secondary" leftIcon={<FiPlus size={11} />}
                onMouseDown={keepFocus} onClick={() => setCreating(true)}>
                Create new build
              </Button>
              <Button size="xs" variant="ghost" onMouseDown={keepFocus} onClick={onClose}>Cancel</Button>
            </HStack>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
