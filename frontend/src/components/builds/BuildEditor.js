'use client';

// The full build editor, used by the Builds tab and the full-screen modal.
//   locked         read-only
//   onToggleLock   shows the Lock/Unlock icon button
//   sidebarToggle  optional leading sidebar toggle rendered in the topbar
// The data note's controls (BuildNoteBar) are shown in the topbar too, in `noteSlot`.

import { useState } from 'react';
import { Button, Flex, HStack, IconButton, Spinner, Text, Tooltip, useToast } from '@chakra-ui/react';
import { FiCopy, FiDownload, FiLock, FiSliders, FiUnlock } from 'react-icons/fi';
import BuildSheet from '@/components/builds/BuildSheet';
import BuildField, { anyText } from '@/components/builds/BuildField';
import SaveState from '@/components/builds/SaveState';
import { buildStore, useBuild, useMediaQuery } from '@/components/builds/useBuild';
import { LIMITS } from '@/utils/buildCalc.mjs';
import { formatBuildBlock } from '@/utils/embedBlocks.mjs';
import { copyText } from '@/utils/clipboard';

function downloadJson({ name, subtitle }, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ name, subtitle, data }, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'build'}.build.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function BuildEditor({ gameId, ptId, buildId, locked = false, onToggleLock, notesApi, sidebarToggle }) {
  const toast = useToast();
  const { entry, data, note, totals, onChange } = useBuild(gameId, buildId);
  const ready = entry.status === 'ok' && Boolean(entry.build);
  const build = ready ? entry.build : null;
  const [noteSlot, setNoteSlot] = useState(null);
  // A tooltip left open by a tap would cover the header's second line.
  const touch = useMediaQuery('(pointer: coarse)');

  const copyEmbed = async () => {
    const ok = await copyText(formatBuildBlock(buildId));
    toast({ title: ok ? 'Embed copied. Paste it into a note.' : 'Could not copy', status: ok ? 'success' : 'error', duration: 2500 });
  };

  return (
    <>
      <div className="notes-editor-topbar build-topbar">
        <HStack spacing={1.5} minW={0} flex={1}>
          {sidebarToggle}
          <FiSliders size={12} style={{ color: 'var(--color-accent)', flexShrink: 0 }} aria-hidden="true" />
          <Text fontSize="xs" fontWeight={600} noOfLines={1} minW={0} style={{ color: 'var(--color-text-primary)' }}>
            {build?.name ?? `Build #${buildId}`}
          </Text>
          {build?.subtitle && (
            <Text fontSize="xs" noOfLines={1} minW={0} style={{ color: 'var(--color-text-muted)' }}>
              · {build.subtitle}
            </Text>
          )}
        </HStack>
        <div ref={setNoteSlot} className="build-topbar-note" />
        {ready && (
          <HStack spacing={1} flexShrink={0}>
            <SaveState entry={entry} gameId={gameId} buildId={buildId} />
            <Tooltip label="Copy note embed" hasArrow placement="bottom" openDelay={300} isDisabled={touch}>
              <IconButton size="xs" variant="ghost" icon={<FiCopy size={13} />}
                aria-label="Copy embed" title="Copy note embed" onClick={copyEmbed} />
            </Tooltip>
            <Tooltip label="Export JSON" hasArrow placement="bottom" openDelay={300} isDisabled={touch}>
              <IconButton size="xs" variant="ghost" icon={<FiDownload size={13} />}
                aria-label="Export JSON" title="Export JSON" onClick={() => downloadJson(build, data)} />
            </Tooltip>
            {onToggleLock && (
              <Tooltip label={locked ? 'Unlock to edit' : 'Lock (read-only)'} hasArrow placement="bottom" openDelay={300}
                isDisabled={touch}>
                <IconButton size="xs" variant="ghost" aria-pressed={locked}
                  icon={locked ? <FiLock size={13} /> : <FiUnlock size={13} />}
                  aria-label={locked ? 'Unlock build' : 'Lock build'}
                  title={locked ? 'Unlock to edit' : 'Lock (read-only)'}
                  onClick={onToggleLock}
                  style={{
                    color: locked ? 'var(--color-text-muted)' : 'var(--color-accent)',
                    background: locked ? 'transparent' : 'var(--color-accent-subtle)',
                  }} />
              </Tooltip>
            )}
          </HStack>
        )}
      </div>

      <div className="build-page-scroll">
        {!ready ? (
          <div className="build-editor-state">
            {entry.status === 'loading' && <Spinner size="sm" style={{ color: 'var(--color-accent)' }} />}
            {entry.status === 'missing' && <Text fontSize="sm">Build #{buildId} not found.</Text>}
            {entry.status === 'error' && (
              <>
                <Text fontSize="sm">Could not load this build.</Text>
                <Button size="xs" variant="secondary" onClick={() => buildStore.load(gameId, buildId)}>Retry</Button>
              </>
            )}
          </div>
        ) : (
          <div className="build-editor">
            {!locked && (
              <Flex gap={2} wrap="wrap" align="center">
                <BuildField size="sm" flex="2 1 200px" className="build-title-input" label="Build name"
                  value={build.name} maxLength={LIMITS.name}
                  onCommit={(name) => buildStore.update(gameId, buildId, { name })} />
                <BuildField size="sm" flex="1 1 160px" label="Subtitle" placeholder="Subtitle, e.g. level 24"
                  value={build.subtitle} parse={anyText} maxLength={LIMITS.subtitle}
                  onCommit={(subtitle) => buildStore.update(gameId, buildId, { subtitle })} />
              </Flex>
            )}
            <div className="build-card">
              <BuildSheet gameId={gameId} ptId={ptId} data={data} note={note} totals={totals} saves={entry.saves}
                canPlay={!locked} canDefine={!locked} onChange={onChange} notesApi={notesApi} noteSlot={noteSlot} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
