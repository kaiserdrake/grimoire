'use client';

import { HStack, IconButton, Spinner, Text, Tooltip } from '@chakra-ui/react';
import { FiCheck, FiRefreshCw } from 'react-icons/fi';
import { buildStore } from '@/components/builds/useBuild';

/** "Saving…", "Saved", or why the last save failed. */
export default function SaveState({ entry, gameId, buildId }) {
  if (entry.saveError) {
    return (
      <HStack spacing={1} className="build-save build-error" role="alert">
        <Text fontSize="xs" noOfLines={1}>Not saved: {entry.saveError}</Text>
        <Tooltip label="Retry save" hasArrow placement="bottom" openDelay={300}>
          <IconButton size="xs" variant="ghost" icon={<FiRefreshCw size={12} />}
            aria-label="Retry save" title="Retry save"
            onClick={() => buildStore.flush(gameId, buildId)} />
        </Tooltip>
      </HStack>
    );
  }
  if (entry.saving || entry.dirty) {
    return (
      <HStack spacing={1} className="build-save" aria-live="polite" style={{ color: 'var(--color-text-muted)' }}>
        <Spinner size="xs" style={{ color: 'var(--color-accent)' }} />
        <Text fontSize="xs">Saving…</Text>
      </HStack>
    );
  }
  if (entry.saved) {
    return (
      <HStack spacing={1} className="build-save" aria-live="polite" style={{ color: 'var(--color-text-muted)' }}>
        <FiCheck size={12} style={{ color: 'var(--color-success)' }} aria-hidden="true" />
        <Text fontSize="xs">Saved</Text>
      </HStack>
    );
  }
  return null;
}
