'use client';

// ── ```build embed ────────────────────────────────────────────────────────────
// A character build inside a note. It reads and writes the build itself (not the
// note), so every embed of it and the Builds tab stay in step. It starts locked.
//
//   raw           block body (see utils/embedBlocks.mjs)
//   noteLocked    the note is locked or presented: read-only, no editing controls
//   onPickBuild   (buildId) => void, rewrites the block; set when unlocked
//   onEditSyntax  () => void; set when the note is unlocked
//   onOpenEditor  (buildId) => void, the full-screen editor
//   notesApi      { open(noteId, ptId) } for "Open data note"

import { useEffect, useMemo, useState } from 'react';
import { Button, IconButton, Skeleton, Tooltip } from '@chakra-ui/react';
import { FiAlertTriangle, FiCode, FiLock, FiMaximize2, FiSliders, FiUnlock } from 'react-icons/fi';
import BuildSheet from '@/components/builds/BuildSheet';
import SaveState from '@/components/builds/SaveState';
import BuildEmbedPicker from '@/components/BuildEmbedPicker';
import { buildStore, useBuild } from '@/components/builds/useBuild';
import { parseBuildBlock } from '@/utils/embedBlocks.mjs';

export default function BuildEmbed({ raw, gameId, noteLocked, onPickBuild, onEditSyntax, onOpenEditor, notesApi }) {
  const { id: buildId } = useMemo(() => parseBuildBlock(raw), [raw]);
  const { entry, data, note, totals, onChange } = useBuild(gameId, buildId);
  const [unlocked, setUnlocked] = useState(false);
  const [picking, setPicking] = useState(null); // 'choose' | 'create'
  useEffect(() => { setUnlocked(false); }, [noteLocked, buildId]);
  const canPlay = unlocked && !noteLocked;

  const picker = picking && onPickBuild && (
    <BuildEmbedPicker gameId={gameId} startCreating={picking === 'create'} onClose={() => setPicking(null)}
      onSelect={(id, { openEditor } = {}) => {
        setPicking(null);
        onPickBuild(id);
        if (openEditor) onOpenEditor?.(id);
      }} />
  );
  const editSyntax = onEditSyntax && (
    <Tooltip label="Edit syntax" hasArrow placement="top" openDelay={300}>
      <IconButton size="xs" variant="ghost" icon={<FiCode size={13} />}
        aria-label="Edit syntax" title="Edit syntax" onClick={onEditSyntax} />
    </Tooltip>
  );

  if (!buildId || entry.status === 'missing' || entry.status === 'error') {
    const message = !buildId ? 'This build block has no valid id.'
      : entry.status === 'missing' ? `Build #${buildId} not found.`
        : `Could not load build #${buildId}.`;
    return (
      <div className="build-card map-embed-problem">
        <FiAlertTriangle size={14} aria-hidden="true" />
        <span className="map-embed-problem-text">{message}</span>
        {entry.status === 'error' && (
          <Button size="xs" variant="secondary" onClick={() => buildStore.load(gameId, buildId)}>Retry</Button>
        )}
        {entry.status !== 'error' && onPickBuild && (
          <>
            <Button size="xs" variant="secondary" onClick={() => setPicking('choose')}>Pick build</Button>
            <Button size="xs" variant="secondary" onClick={() => setPicking('create')}>New build</Button>
          </>
        )}
        {editSyntax}
        {picker}
      </div>
    );
  }

  const { build } = entry;
  const openEditor = !noteLocked && onOpenEditor ? () => onOpenEditor(buildId) : null;
  return (
    <div className="build-card build-embed">
      <div className="build-bar">
        <FiSliders size={13} style={{ color: 'var(--color-accent)', flexShrink: 0 }} aria-hidden="true" />
        <span className="build-title build-ellipsis">{build?.name ?? `Build #${buildId}`}</span>
        {build?.subtitle && <span className="build-muted build-ellipsis">· {build.subtitle}</span>}
        <span className="build-bar-actions">
          {!noteLocked && <SaveState entry={entry} gameId={gameId} buildId={buildId} />}
          {build && !noteLocked && (
            <>
              <Tooltip label={unlocked ? 'Lock build' : 'Unlock to swap gear and ranks'} hasArrow placement="top" openDelay={300}>
                <IconButton size="xs" variant="ghost" aria-pressed={!unlocked}
                  icon={unlocked ? <FiUnlock size={13} /> : <FiLock size={13} />}
                  aria-label={unlocked ? 'Lock build' : 'Unlock build'}
                  title={unlocked ? 'Lock build' : 'Unlock to swap gear and ranks'}
                  onClick={() => setUnlocked((v) => !v)}
                  style={{
                    color: unlocked ? 'var(--color-accent)' : 'var(--color-text-muted)',
                    background: unlocked ? 'var(--color-accent-subtle)' : 'transparent',
                  }} />
              </Tooltip>
              {openEditor && (
                <Tooltip label="Open full build editor" hasArrow placement="top" openDelay={300}>
                  <IconButton size="xs" variant="ghost" icon={<FiMaximize2 size={13} />}
                    aria-label="Edit build" title="Open full build editor" onClick={openEditor} />
                </Tooltip>
              )}
            </>
          )}
          {editSyntax}
        </span>
      </div>
      {build ? (
        <BuildSheet key={buildId} gameId={gameId} data={data} note={note} totals={totals} saves={entry.saves}
          canPlay={canPlay} canDefine={false} onChange={onChange} notesApi={noteLocked ? undefined : notesApi}
          emptyAction={openEditor && <Button size="xs" variant="secondary" onClick={openEditor}>Edit build</Button>} />
      ) : (
        <Skeleton height="120px" startColor="var(--color-bg-subtle)" endColor="var(--color-border-subtle)" />
      )}
      {picker}
    </div>
  );
}
